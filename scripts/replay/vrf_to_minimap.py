"""Reduce a vrfkit export to the VAL Master minimap bundle (schema 1).

Usage:
    python vrf_to_minimap.py <export-dir> [--me <puuid>] [--derived <dir>] [--out <dir>]

Machine settings (your PUUID, the vrfkit clone, the cache folder) come from `.env.local`;
see `_env.py` and the README next to this file.

Inputs
    <export-dir>   written by `vrfkit export ... --checkpoints`
    <derived-dir>  spike_carrier.parquet and active_effects.parquet from vrfkit's tools/
                   (default: <export-dir>-derived). Both are optional; their sections stay empty.

Outputs (in --out, default <derived-dir>)
    minimap.v1.json.gz   the bundle the browser loads
    bundle-report.txt    counts and warnings

Positions stay in world units (cm). The map transform is applied by the UI.
Nothing about agents, weapons or maps is hardcoded here: agent ids come from the replay's
playerLoadouts, weapon names from vrfkit's equippable table, map data from valorant-api.com.
"""
import argparse
import bisect
import gzip
import json
import math
import re
import struct
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

import duckdb

import _env

SCHEMA = 1
REDUCER_VERSION = "0.9.1"
# 0.2.0: effects also hold the ability actors vrfkit's keyword filter leaves out (Sova's bolts,
#        Raze's grenades, KAY/O's knife, Fade's prowlers...), with `kind` "other".
# 0.3.0: effects may carry `points` (a wall's shape, point by point, timed) and `track` (a
#        projectile's or a pawn's movement), both as [t, x, y] rows.
# 0.4.0: `kits`: by player, each ability's charges over time and their ultimate points.
# 0.5.0: a projectile on a precalculated path (Curveball, Flashbulb) has no movement to track:
#        its `track` is where it was thrown from and where the game says it went off.
# 0.6.0: `blinds`: by player, the [start, end] of every flash and nearsight that hit them.
# 0.7.0: `vitals`: by player, [t, health, armour] whenever either changes.
# 0.8.0: `reveals`: by player, the [start, end] of every time a Recon Bolt's wave showed them to the
#        other team.
# 0.9.0: heights, for the 3D map. Player samples gain `z` and `pitch` at the end of each row, pawn
#        samples too; every effect gains `z` and, when turned, `rot` (where its actor appeared); a
#        projectile gains `flight` (every replicated sample, [t, x, y, z, vx, vy, vz]); and, where the
#        game sends them: `radius` (a zone's), `pop` and `stuckRot` (where a thrown thing stuck or goes
#        off, and its turn on what it stuck to), `possessed` (when a camera or drone was looked
#        through), `target` (the player a dart stuck to), `lastHit` (when it last took damage).
#        `allReveals`: by player, every [start, end, source] the game showed them to the other team
#        (source "recon", "dart", "drone", "theft", "haunt", "cage", "trapwire", "self" for a blip at
#        their own cast, or null); `reveals` stays the Recon Bolt's only.
# 0.9.1: a cast of Sova's Hunter's Fury gains `shots`: each shot's [charge, fire] (ms), from the
#        laser's states, so the 3D map can draw each beam.

# Leaf prefixes of the actors an ability puts in the world; `Ability_` controllers and `Gun_` weapons
# are not among them.
ABILITY_ACTOR_PREFIXES = ("projectile_", "gameobject_", "zone_", "patch_", "pawn_")
# The calls a wall's manager makes as the wall forms, one point each.
WALL_POINT_FIELDS = ("MulticastAddAnchor.Translation", "MulticastAddSmokeScreenPoint.Translation",
                     "MulticastAddTunnelPoint.Translation")
# Spacing of the kept samples of a projectile's or a pawn's movement.
TRACK_MS = 100
# Hunter's Fury (0.9.1 cast `shots`): the laser that fires it, and how long a shot charges (its TimerLength).
FURY_LASER = "Ability_Hunter_X_LaserMulti"
FURY_CHARGE_MS = 1000
# What showed a player to the other team (0.9.0 `allReveals`), besides the Recon Bolt's wave.
DART_TAG = "GumshoeTrackingDart"           # GameObject_RemovableObject_GumshoeTrackingDart: the dart on its enemy
THEFT_HAT = "Gumshoe_X_InterrogateHat"     # Cypher's Neural Theft
THEFT_REVEAL_MS = 8000                     # its two pings (1 s + 2 s, then 2 s later) and their reveals
DRONE_DART = "Hunter_E_Drone_RevealDart"   # Sova's Owl Drone dart: ~0.8 s reveals while it is on its enemy
HAUNT_EYE = "BountyHunter_E_LoSReveal"     # Fade's Haunt: the eye that shows what it sees
CAGE_ZONE = "Zone_Gumshoe_Q_Cage"          # Cypher's Cyber Cage: an enemy inside as it goes up shows for 1 s
CAGE_UP_MS = 500                           # how soon after the cage goes up such a reveal starts
BLIP_MS = 200                              # a blip this short at the player's own cast (Chamber's Rendezvous)
TRAPWIRE_ANCHOR = "TripWire_C"             # GameObject_Gumshoe_4_TripWire_C: one end of Cypher's Trapwire
TRAPWIRE_END = "TripWire_SecondWire_C"     # its other end, set at the same moment by the same player
TRAPWIRE_CM = 150                          # an enemy this near the wire's line, seen from above, tripped it
TRAPWIRE_Z_CM = 300                        # and no further above or below the wire at that point
MAPS_URL = "https://valorant-api.com/v1/maps"

# Comp_AbilityStatisticsReplicator Slot values. Not documented anywhere; derived by lining casts
# up with characterUltimateUsed events (9) and with the Ability_4 / Ability_Q / Ability_E class
# path segment of the actor each cast spawns. gate2_check.py re-measures the agreement.
SLOT_KEYS = {3: "C", 4: "Q", 5: "E", 9: "X"}

# Which key each ability controller is on. The folder and the `_4_` / `_Q_` / `_E_` in a class name
# do not say (Raze's Boom Bot is `Ability_E` and on C). From the casts that line up with each
# controller's charges going down, over the 68 replays of 2026-11-08, checked against the game.
ABILITY_KEYS = {
    "Aggrobot_C_ExplodeyPatch": "C", "Q_Aggrobot_SeekerNade": "Q", "E_Aggrobot_DiscTurret": "E",
    "BountyHunter_4_WolfHoundBendable": "C", "Q_BountyHunter_TetherDivebomb": "Q", "E_BountyHunter_ReconDivebomb": "E",
    "Breach_4_FusionBlast": "C", "Breach_Q_Flash": "Q", "Breach_E_Fissure": "E",
    "Cable_E_CableJam": "C", "Cable_Q_SoundSensor": "Q", "Cable_4_NetToss": "E",
    "Cashew_4_Spider_LockOn": "C", "Cashew_Q_ShellShockGrenade": "Q", "Cashew_E_Airstrike": "E",
    "Clay_E_Boomba": "C", "Clay_Q_Satchel": "Q", "Clay_4_ClusterGrenade": "E",
    "Deadeye_4_Trap": "C", "Deadeye_Q_Pistol": "Q", "Deadeye_E_Teleporter_Tethers": "E",
    "Grenadier_Q_BasicSemtex": "C", "Grenadier_C_Flash": "Q", "E_Grenadier_EMPKnife": "E",
    "Guide_4_Heal": "C", "Guide_Q_PossessableScout": "Q", "Guide_E_HawkFlash": "E",
    "Gumshoe_4_TripWire": "C", "Gumshoe_E_TripWire": "C", "Gumshoe_4_CageTrap": "Q", "Gumshoe_Q_CageTrap": "Q",
    "Gumshoe_E_Camera": "E", "Gumshoe_Q_Camera": "E",
    "Hunter_E_DeployDrone": "C", "Hunter_4_BoltExplosive": "Q", "Hunter_Q_RevealBolt_Signature": "E",
    "Iris_Thumper": "C", "Iris_Harmonize": "Q", "Iris_E_MT_Smoke_Production": "E",
    "Killjoy_4_RemoteBees_MultiDetonate": "C", "Killjoy_Q_Alarmbot": "Q", "Killjoy_E_Turret": "E",
    "Mage_4_SplashGrenade": "C", "Mage_Q_Wall": "Q", "Mage_E_WorldSmoke": "E",
    "Nox_BarbedWire": "C", "Nox_FlashTrap": "E",
    "Pandemic_Q_AcidGrenade": "C", "Pandemic_4_SmokeGrenade": "Q", "Pandemic_E_SmokeScreen": "E",
    "Paprika_4_PullBlast": "C", "Paprika_Q_RedirectFlash": "Q", "Paprika_E_RedirectPull": "E",
    "Phoenix_Q_FireballWall_Production": "C", "Phoenix_4_Molotov_Production": "Q", "Phoenix_E_FlareCurve_Production": "E",
    "Pine_4_UsableTP": "C", "Pine_Q_SeizeTrap": "Q", "Pine_E_RadEater": "E",
    "Rift_4_BlackHole": "C", "Rift_Q_FlashBurst": "Q", "Rift_E_TransformRift_Smoke": "E",
    "Sarge_E_SpeedStim": "C", "Sarge_Q_Molotov_Production": "Q", "Sarge_4_MapTargetSmoke_Production": "E",
    "Sequoia_4_Wave": "C", "Sequoia_Q_FragileMissilePrototypeEquipped": "Q", "Sequoia_E_WreckingBall": "E",
    "Smonk_BFArmor_Reactive": "C", "Q_Smonk_DebuffKnife": "Q", "Smonk_E_MapTargetSmokeV2": "E",
    "Sprinter_4_Tunnel_Production": "C", "Sprinter_Q_GroundStrike_Production": "Q", "Sprinter_E_Sprint_Production": "E",
    "Stealth_4_Decoy": "C", "Stealth_Q_BounceFlash": "Q", "Stealth_E_Teleport": "E",
    "Terra_C_TimeSlowGrenade": "C", "Terra_Q_DoubleDash": "Q", "Terra_E_RewindTime": "E",
    "Thorne_E_Wall_Fortifying": "C", "Thorne_4_SlowField_Production": "Q", "Thorne_Q_Heal_Production_New": "E",
    # Soul orbs: one resource for Devour (Q) and Dismiss (E).
    "Vampire_4_NearsightAoE": "C", "Vampire_Q_Heal": "QE",
    "Wraith_E_ShortTeleport": "C", "Wraith_Q_NearsightMissile": "Q", "Wraith_4_Smoke": "E",
    "Wushu_4_Smoke": "C", "Wushu_Q_CycloneBoost": "Q", "Wushu_E_Dash": "E", "Wushu_E_Dash_Production": "E",
}
# Ultimate points, by the agent's codename, for a player who never used theirs in the match: the
# most any player of that agent held in those replays. Otherwise the points they had when it reset.
ULT_POINTS = {
    "aggrobot": 8, "bountyhunter": 8, "breach": 8, "cable": 7, "cashew": 9, "clay": 8, "deadeye": 8, "grenadier": 8,
    "guide": 8, "gumshoe": 7, "hunter": 8, "iris": 8, "killjoy": 9, "mage": 7, "nox": 8, "pandemic": 9, "paprika": 8,
    "phoenix": 7, "pine": 7, "rift": 7, "sarge": 8, "sequoia": 7, "smonk": 8, "sprinter": 8, "stealth": 8, "terra": 8,
    "thorne": 7, "vampire": 7, "wraith": 7, "wushu": 8,
}

# A blind shorter than this is a flash barely caught at the edge of the screen.
BLIND_MIN_MS = 200
NEARSIGHT_SOURCES = {"Projectile_Wraith_Q_NearsightMissile_C", "GameObject_Vampire_4_NearsightAOE_Source_C"}
NEARSIGHT_STATS = {"EnemiesNearsighted", "AlliesNearsighted"}
NEARSIGHT_AFTER_MS = 4000
# Recon Bolt (GameObject_Hunter_Q_SonarPing): each wave spreads 30 m in 1.875 s, so it reaches a player
# d cm away d / 1.6 ms after the ping starts. A reveal that starts this close to that moment is the
# wave's; the others in the same list come from cameras, darts and the like.
SONAR_PING = "GameObject_Hunter_Q_SonarPing_C"
SONAR_CM_PER_MS = 3000 / 1875
SONAR_RADIUS_CM = 3000
SONAR_LAG_MS = 600
# A wave shows a player for 1.0 s. When they stay shown longer, something else is showing them.
SONAR_REVEAL_MAX_MS = 1250
EFFECT_STAT = re.compile(r"^AbilityCastsThisRound\[(\d+)\]\.Effects\[(\d+)\]\.LocalizedStat_")
EFFECT_TARGET = re.compile(r"^AbilityCastsThisRound\[(\d+)\]\.Effects\[(\d+)\]\.AffectedTargetsArray\[(\d+)\]\.(AffectedPlayer|Value)_")

CAST_FIELD = re.compile(r"^AbilityCastsThisRound\[(\d+)\]\.([A-Za-z]+)_\d+_[0-9A-F]{32}$")


def unpack_int(raw):
    """Unreal SerializeIntPacked: 7 value bits per byte, low bit set when another byte follows."""
    value = 0
    for i, byte in enumerate(raw or b""):
        value |= (byte >> 1) << (7 * i)
        if not byte & 1:
            break
    return value


def parse_vec(text):
    if not text:
        return None
    return [float(part) for part in text.strip("()").split(",")]


def signed_pitch(pitch):
    """The game sends pitch as 0..360; looking up is positive, down negative."""
    return round(((pitch or 0) + 180) % 360 - 180)


def whole(value):
    return None if value is None else round(value)


def rep_movement(raw, count):
    """FRepMovement's bits, for a row vrfkit leaves unread (Cypher's Cyber Cage in flight): 4 flag bits; the
    location (a 7-bit header whose low 6 bits give the bits per component, then three two's-complement whole
    numbers); the rotation (three of: a bit, then a byte if it is set); the velocity, as the location. Checked
    on 2de69be2 against the rows vrfkit reads: 3987 of 4000 agree, the rest are a scaled kind not needed here.
    None when the bits are not that."""
    data, pos = bytes(raw or b""), [0]

    def bits(k):
        value = 0
        for i in range(k):
            if pos[0] >= count:
                raise EOFError
            value |= ((data[pos[0] >> 3] >> (pos[0] & 7)) & 1) << i
            pos[0] += 1
        return value

    def vector():
        n = bits(7) & 63
        if n == 0:
            raise ValueError("full floats")
        return [v - (1 << n) if v >= 1 << (n - 1) else v for v in (bits(n), bits(n), bits(n))]

    try:
        bits(4)
        location = vector()
        for _ in range(3):
            if bits(1):
                bits(8)
        velocity = vector()
    except (EOFError, ValueError, IndexError, TypeError):
        return None
    if pos[0] != count:
        return None
    return {"location": dict(zip("xyz", location)), "linear_velocity": dict(zip("xyz", velocity))}


class Timeline:
    """Step function: value at t is the value of the last change at or before t."""

    def __init__(self, changes):
        changes = sorted(changes, key=lambda c: c[0])
        self.times = [c[0] for c in changes]
        self.values = [c[1] for c in changes]

    def at(self, t, default=None):
        i = bisect.bisect_right(self.times, t) - 1
        return self.values[i] if i >= 0 else default


def load_maps(cache_path):
    if cache_path.exists():
        return json.loads(cache_path.read_text(encoding="utf-8"))
    request = urllib.request.Request(MAPS_URL, headers={"User-Agent": "val-master-replay-engine"})
    maps = json.load(urllib.request.urlopen(request, timeout=30))["data"]
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(json.dumps(maps), encoding="utf-8")
    return maps


def load_equippables(tools_dir):
    sys.path.insert(0, str(tools_dir))
    try:
        from equippable_table import EQUIPPABLE_BY_PATH
    except ImportError:
        return {}
    finally:
        sys.path.pop(0)
    return EQUIPPABLE_BY_PATH


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("export", type=Path)
    ap.add_argument("--me", help="your PUUID (manifest subject); decides ALLY / ENEMY. Several, comma-separated, "
                                 "if you play on more than one account. Default: VAL_REPLAY_ME")
    ap.add_argument("--derived", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--hz", type=int, default=10)
    ap.add_argument("--vrfkit-tools", type=Path, help="default: the tools/ folder of the vrfkit clone")
    ap.add_argument("--vrfkit-ref", default=None, help="vrfkit release / commit that wrote the export")
    ap.add_argument("--maps-cache", type=Path, help="default: <VAL_REPLAY_HOME>/cache/valorant-api-maps.json")
    args = ap.parse_args()
    args.me = args.me or _env.me()
    args.vrfkit_tools = args.vrfkit_tools or _env.vrfkit_tools()
    args.maps_cache = args.maps_cache or _env.cache_dir() / "valorant-api-maps.json"

    export = args.export
    derived = args.derived or export.with_name(export.name + "-derived")
    out_dir = args.out or derived
    out_dir.mkdir(parents=True, exist_ok=True)
    step = 1000 // args.hz
    warnings = []

    con = duckdb.connect()
    for table in ("fields", "movement", "actors", "events"):
        con.execute(f"create view {table} as select * from '{(export / (table + '.parquet')).as_posix()}'")
    manifest = json.loads((export / "manifest.json").read_text(encoding="utf-8"))
    live_position = "not (pos_x < -49000 and pos_z < -49000)"  # vrfkit's far-away slot for hidden actors

    # ---- match ----------------------------------------------------------------------------
    map_url = manifest["level_names_and_times"][0]["name"]
    game_map = next((m for m in load_maps(args.maps_cache) if m["mapUrl"] == map_url), None)
    if game_map is None:
        warnings.append(f"map {map_url} not found on valorant-api.com; mapUuid and plant sites are empty")
    recorded = datetime(1, 1, 1, tzinfo=timezone.utc) + timedelta(microseconds=manifest["timestamp_ticks"] // 10)
    match = {
        "matchId": manifest["friendly_name"],
        "mapUuid": game_map["uuid"] if game_map else None,
        "mapUrl": map_url,
        "build": manifest["replay_build"].split("+")[-1],
        "recordedAt": recorded.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "durationMs": manifest["duration_ms"],
    }

    # ---- players and teams ----------------------------------------------------------------
    agent_ids = {}
    for blob in manifest.get("game_specific_data", []):
        data = json.loads(blob) if isinstance(blob, str) else blob
        for loadout in data.get("playerLoadouts", []) if isinstance(data, dict) else []:
            agent_ids[loadout["subject"]] = loadout.get("characterId")

    team_of_state = {
        actor: unpack_int(raw)
        for actor, raw in con.execute(
            "select actor_net_guid, raw_bits from fields "
            "where group_path like '%PlayerState_C' and field_name = 'AssignedTeamState'").fetchall()
    }
    roster = sorted(manifest["players"], key=lambda p: p["character_net_guid"])
    subjects = [p["subject"] for p in roster]
    mine = [puuid.strip() for puuid in args.me.split(",") if puuid.strip()]
    args.me = next((puuid for puuid in mine if puuid in subjects), None)
    if args.me is None:
        sys.exit(f"none of your PUUIDs ({', '.join(p[:8] for p in mine)}) is among this replay's "
                 f"{len(subjects)} players: not your match, or another account (add it to VAL_REPLAY_ME)")

    # A player has one body per connection: someone who drops and comes back is given a new one,
    # and the manifest lists only the latest. Every body a player state ever spawned belongs to
    # that player, or the earlier body's kills and movement would have no owner.
    subject_of = {p["character_net_guid"]: p["subject"] for p in roster}
    state_subject = {p["actor_net_guid"]: p["subject"] for p in roster}
    for state, body in con.execute("""
            select actor_net_guid, value_i64 from fields
            where group_path like '%PlayerState_C' and field_name = 'SpawnedCharacter' and value_i64 > 0
            order by time_ms, packet_id""").fetchall():
        if state in state_subject:
            subject_of.setdefault(body, state_subject[state])
    bodies = sorted(subject_of)
    body_sql = ", ".join(str(b) for b in bodies)
    if len(bodies) > len(subjects):
        warnings.append(f"{len(bodies) - len(subjects)} player(s) reconnected with a new body; "
                        "their tracks and kills are joined under one player")
    team_of = {p["subject"]: team_of_state.get(p["actor_net_guid"]) for p in roster}

    # Things an agent controls (a camera, a drone, Gekko's Wingman) name their player as Instigator.
    instigator = dict(con.execute(f"""
        select actor_net_guid, min(value_i64) from fields
        where field_name = 'Instigator' and value_i64 in ({body_sql}) group by 1""").fetchall())

    def player_behind(guid):
        """The player for a body, or for something that player controls. Wingman plants the spike."""
        return subject_of.get(guid) or subject_of.get(instigator.get(guid))

    events = con.execute('select "group", time1, word0, word1 from events order by time1').fetchall()
    buy_starts = [t for group, t, *_ in events if group == "roundStarted"]
    switches = [t for group, t, *_ in events if group == "switchTeams"]
    plants_ev = [t for group, t, *_ in events if group == "spikePlanted"]
    defuses_ev = [t for group, t, *_ in events if group == "spikeDefused"]
    deaths = [(t, killer, victim) for group, t, killer, victim in events if group == "characterDeath"]

    if None in team_of.values():
        # Builds before 13.01 do not name AssignedTeamState. Each team starts round 1 in its own
        # spawn, so the two groups standing apart three seconds in are the two teams. (Killer and
        # victim being on opposite teams would also do, until one teammate dies to another's ability.)
        warnings.append("AssignedTeamState not in this export; teams derived from the round 1 spawn positions")
        probe = buy_starts[0] + 3000
        spots = {}
        for body, x, y in con.execute(f"""
                select character_net_guid, arg_min(pos_x, time_ms), arg_min(pos_y, time_ms) from movement
                where time_ms >= {probe} and time_ms < {probe + 5000} and {live_position}
                  and character_net_guid in ({body_sql})
                group by 1 order by 1""").fetchall():
            spots.setdefault(subject_of[body], (x, y))
        if args.me not in spots:
            sys.exit("cannot tell the teams apart: you were not in the match when round 1 started")
        # The player farthest from me is in the other spawn; everyone joins whichever of us two is nearer.
        other_side = max(spots, key=lambda s: (math.dist(spots[s], spots[args.me]), s))
        team_of = {s: 1 if math.dist(spots[s], spots[args.me]) <= math.dist(spots[s], spots[other_side]) else 2
                   for s in spots}
        # Someone who connected after round 1 began has no spawn position. Whoever they killed or
        # were killed by is on the other team; take the majority, since friendly fire exists.
        for late in sorted(set(subjects) - set(spots)):
            votes = {1: 0, 2: 0}
            for _, killer, victim in deaths:
                a, b = subject_of.get(killer), subject_of.get(victim)
                opponent = b if a == late else a if b == late else None
                if opponent in team_of and opponent != late:
                    votes[3 - team_of[opponent]] += 1
            if votes[1] == votes[2]:
                sys.exit(f"cannot tell which team {late[:8]} is on: not in the match at round 1, and no clear kills")
            team_of[late] = 1 if votes[1] > votes[2] else 2
    team_ids = sorted(set(team_of.values()))
    if len(team_ids) != 2:
        sys.exit(f"expected two teams, found {team_ids}")
    ally_team = team_of[args.me]
    enemy_team = next(t for t in team_ids if t != ally_team)
    label = {ally_team: "ALLY", enemy_team: "ENEMY"}

    # ---- rounds ---------------------------------------------------------------------------
    # The game's own phase timer. A reset to ~100 s is the barrier drop; ~45 s is a pistol-round
    # buy phase or a spike plant; ~7 s is the end-of-round phase. Builds before 13.01 name only
    # DisplayRemainingTime, which carries the same resets.
    timer_fields = {name for (name,) in con.execute("""
        select distinct field_name from fields where group_path like '%GameState_C'
          and field_name in ('StateRemainingTime', 'DisplayRemainingTime')""").fetchall()}
    timer_field = next((f for f in ("StateRemainingTime", "DisplayRemainingTime") if f in timer_fields), None)
    if timer_field is None:
        warnings.append("no round timer field in this export; barrier times are empty")
    resets = con.execute(f"""
        with timer as (
            select time_ms, value_f64 as v, lag(value_f64) over (order by time_ms, packet_id) as prev
            from fields where group_path like '%GameState_C' and field_name = '{timer_field}')
        select time_ms, v from timer where v > prev + 1 order by time_ms""").fetchall()

    results = {}
    for name, value_str in con.execute("""
            select field_name, value_str from fields
            where group_path like '%GameState_C' and field_name like 'RoundResults[%].%'
              and value_str is not null""").fetchall():
        index, member = re.match(r"RoundResults\[(\d+)\]\.(\w+)", name).groups()
        results.setdefault(int(index), {})[member] = value_str
    for index, t in con.execute("""
            select value_i64, time_ms from fields
            where group_path like '%GameState_C' and field_name like 'RoundResults[%].RoundNumber'""").fetchall():
        results.setdefault(index, {})["t"] = t

    role_changes = {team: [] for team in team_ids}
    for t, team, raw in con.execute("""
            select time_ms, actor_net_guid, raw_bits from fields
            where group_path like '%BaseTeamState' and field_name = 'TeamRole' order by time_ms""").fetchall():
        if team in role_changes:
            role_changes[team].append((t, raw[0]))
    role_at = {team: Timeline(changes) for team, changes in role_changes.items()}

    # ---- spike ----------------------------------------------------------------------------
    plant_rpc = {}
    for t, name, value_str, raw in con.execute("""
            select time_ms, field_name, value_str, raw_bits from fields
            where group_path like '%Comp_BombEvents_C_ClassNetCache' and field_name like 'BombPlantedRPC.%'
            """).fetchall():
        entry = plant_rpc.setdefault(t, {})
        if name.endswith(".PlantLocation"):
            entry["loc"] = parse_vec(value_str)
        elif name.endswith(".BombPlanter"):
            entry["planter"] = unpack_int(raw)
    defuse_rpc = {
        t: unpack_int(raw) for t, raw in con.execute("""
            select time_ms, raw_bits from fields
            where group_path like '%Comp_BombEvents_C_ClassNetCache'
              and field_name = 'BombDefusedRPC.DefusingCharacter'""").fetchall()
    }

    def nearest(mapping, t, tolerance=500):
        best = min(mapping, key=lambda k: abs(k - t), default=None)
        return mapping[best] if best is not None and abs(best - t) <= tolerance else None

    site_callouts = [c for c in (game_map or {}).get("callouts") or [] if c["regionName"] == "Site"]

    def site_of(x, y):
        if not site_callouts:
            return None
        nearest_site = min(site_callouts, key=lambda c: (c["location"]["x"] - x) ** 2 + (c["location"]["y"] - y) ** 2)
        return nearest_site["superRegionName"]

    def round_of(t):
        return max(bisect.bisect_right(buy_starts, t), 1)

    spike_plants = []
    for t in plants_ev:
        rpc = nearest(plant_rpc, t) or {}
        loc = rpc.get("loc")
        spike_plants.append({
            "t": t, "round": round_of(t),
            "site": site_of(loc[0], loc[1]) if loc else None,
            "x": round(loc[0]) if loc else None, "y": round(loc[1]) if loc else None,
            "player": player_behind(rpc.get("planter")),
        })
        if not loc:
            warnings.append(f"plant at {t} ms has no BombPlantedRPC location")
    spike_defuses = [{"t": t, "round": round_of(t), "player": player_behind(nearest(defuse_rpc, t))}
                     for t in defuses_ev]

    # Whoever plants is attacking. That anchors both ways of reading sides.
    planting_team = [(p["t"], team_of[p["player"]]) for p in spike_plants if p["player"]]
    if all(role_changes[team] for team in team_ids):
        # 13.01+: each team state replicates its role; the planter names the value for "attacker".
        attacker_votes = {role_at[team].at(t) for t, team in planting_team}
        if len(attacker_votes) == 1:
            attacker_role = attacker_votes.pop()
        else:
            attacker_role = 1
            warnings.append(f"attacker role value not derivable from plants ({sorted(attacker_votes)}); assumed 1")

        def role_name(team, t):
            value = role_at[team].at(t)
            if value is None:
                return None
            return "attacker" if value == attacker_role else "defender"
    else:
        # Older builds: sides are fixed between switchTeams events, and alternate across them.
        warnings.append("TeamRole not in this export; sides derived from planters and switchTeams events")
        attackers = {}
        for t, team in planting_team:
            segment = bisect.bisect_right(switches, t)
            if attackers.setdefault(segment, team) != team:
                warnings.append(f"both teams planted between two side switches (segment {segment})")

        def role_name(team, t):
            segment = bisect.bisect_right(switches, t)
            known = min(attackers, key=lambda s: abs(s - segment), default=None)
            if known is None:
                return None
            attacking = attackers[known] if (segment - known) % 2 == 0 else next(
                other for other in team_ids if other != attackers[known])
            return "attacker" if team == attacking else "defender"

    rounds = []
    for i, buy_start in enumerate(buy_starts):
        next_start = buy_starts[i + 1] if i + 1 < len(buy_starts) else manifest["duration_ms"] + 1
        # Above 60 s only the round timer qualifies (100 s; 12.02 shows one transient 145 s row).
        barrier = next((t for t, v in resets if buy_start <= t < next_start and v > 60), None)
        if barrier is None:
            warnings.append(f"round {i + 1}: no barrier-drop timer reset found")
        result = results.get(i, {})
        end = result.get("t")
        winner = None
        if result.get("WinningTeamRole") and end is not None:
            winner = next((label[team] for team in team_ids
                           if role_name(team, end) == result["WinningTeamRole"]), None)
        if winner is None:
            warnings.append(f"round {i + 1}: winner not resolved")
        rounds.append({
            "n": i + 1,
            "buyStartMs": buy_start,
            "barrierMs": barrier,
            "endMs": end,
            "side": role_name(ally_team, barrier if barrier is not None else buy_start + 1000),
            "winner": winner,
            "how": result.get("RoundResult"),
            "plant": next((p["t"] for p in spike_plants if p["round"] == i + 1), None),
            "defuse": next((d["t"] for d in spike_defuses if d["round"] == i + 1), None),
        })

    color = {}
    for rnd, result in zip(rounds, (results.get(i, {}) for i in range(len(rounds)))):
        if rnd["winner"] and result.get("WinningTeam"):
            color.setdefault(rnd["winner"], set()).add(result["WinningTeam"])
    for side, names in color.items():
        if len(names) != 1:
            warnings.append(f"{side} won rounds under more than one team name: {sorted(names)}")
    names = {side: sorted(n)[0] for side, n in color.items() if len(n) == 1}
    if len(names) == 1:  # a team that never won a round still has the other name
        (known_side, known_name), = names.items()
        other = {"Red": "Blue", "Blue": "Red"}.get(known_name)
        if other:
            names["ENEMY" if known_side == "ALLY" else "ALLY"] = other

    players = [{
        "subject": p["subject"],
        "agentId": agent_ids.get(p["subject"]),
        "team": label[team_of[p["subject"]]],
        "teamName": names.get(label[team_of[p["subject"]]]),
        "body": p["character_net_guid"],
        "isMe": p["subject"] == args.me,
    } for p in sorted(manifest["players"], key=lambda p: p["character_net_guid"])]

    # ---- weapons --------------------------------------------------------------------------
    equippables = load_equippables(args.vrfkit_tools)
    if not equippables:
        warnings.append(f"equippable_table.py not found in {args.vrfkit_tools}; weapons carry class names only")
    actor_class = dict(con.execute("""
        select actor_net_guid, min(coalesce(archetype_path, class_path))
        from actors where event = 'open' group by 1""").fetchall())
    weapons, weapon_index = [], {}

    def weapon_id(guid):
        path = actor_class.get(guid)
        if not path:
            return None
        if path not in weapon_index:
            name, category, _ = equippables.get(path, (None, None, None))
            weapon_index[path] = len(weapons)
            weapons.append({"cls": path.removeprefix("Default__"), "name": name, "cat": category})
        return weapon_index[path]

    equip_changes = {s: [] for s in subjects}
    for t, body, guid in con.execute(f"""
            select time_ms, actor_net_guid, value_i64 from fields
            where group_path like '%AresInventory' and field_name = 'NewCurrentEquippable'
              and actor_net_guid in ({body_sql})
            order by time_ms, packet_id, actor_net_guid, value_i64""").fetchall():
        equip_changes[subject_of[body]].append((t, weapon_id(guid)))
    equipped = {s: Timeline(changes) for s, changes in equip_changes.items()}

    # ---- alive ----------------------------------------------------------------------------
    # Alive from every (re)spawn until the next death. AresInventory.RespawnNumber is written at
    # each round start and at each revive (Sage resurrection, Clove's Not Dead Yet).
    life_changes = {s: [(t, 1) for t in buy_starts] for s in subjects}
    for t, body in con.execute(f"""
            select time_ms, actor_net_guid from fields
            where group_path like '%AresInventory' and field_name = 'RespawnNumber'
              and actor_net_guid in ({body_sql})""").fetchall():
        life_changes[subject_of[body]].append((t, 1))
    for t, _, victim in deaths:
        if victim in subject_of:
            life_changes[subject_of[victim]].append((t, 0))
    alive = {s: Timeline(changes) for s, changes in life_changes.items()}

    # ---- tracks ---------------------------------------------------------------------------
    # 0.9.0: each row ends with the height (cm, the capsule's middle) and the pitch (degrees, up positive).
    # The height and pitch also break ties, so the same replay always gives the same file.
    samples = con.execute(f"""
        select character_net_guid, time_ms, pos_x, pos_y, yaw, pos_z, pitch from (
            select *, row_number() over (
                partition by character_net_guid, time_ms // {step}
                order by time_ms, packet_id, pos_x, pos_y, yaw, pos_z, pitch) as rn
            from movement where {live_position})
        where rn = 1 order by character_net_guid, time_ms""").fetchall()
    by_player = {s: [] for s in subjects}
    pawn_samples = {}
    for guid, t, x, y, yaw, z, pitch in samples:
        subject = subject_of.get(guid)
        if subject:
            by_player[subject].append([t, round(x), round(y), round(yaw) % 360, alive[subject].at(t, 1),
                                       equipped[subject].at(t), whole(z), signed_pitch(pitch)])
        else:
            pawn_samples.setdefault(guid, []).append(
                [t, round(x), round(y), round(yaw) % 360, whole(z), signed_pitch(pitch)])

    for rows in by_player.values():  # a reconnected player's bodies follow one another in time
        rows.sort(key=lambda row: row[0])

    # ---- pawns (cameras, drones, Clove's after-death form) ---------------------------------
    pawns = [{
        "cls": (actor_class.get(guid) or "unknown").removeprefix("Default__"),
        "owner": subject_of.get(instigator.get(guid)),
        "from": rows[0][0], "to": rows[-1][0],
        "samples": rows,
    } for guid, rows in sorted(pawn_samples.items(), key=lambda item: (item[1][0][0], item[0]))]

    # ---- kills ----------------------------------------------------------------------------
    killing_hits = con.execute("""
        with rpc as (
            select packet_id, actor_net_guid, time_ms, split_part(field_name, '.', 1) as rpc,
                   split_part(field_name, '.', 2) as member, value_i64, value_bool
            from fields where field_name like 'MulticastNotifyDamage\\_%' escape '\\')
        select min(time_ms),
               max(value_i64) filter (where member = 'Character'),
               max(value_i64) filter (where member = 'EquippableUsed'),
               max(value_i64) filter (where member = 'DamageCauser')
        from rpc group by packet_id, actor_net_guid, rpc
        having bool_or(member = 'bDamageKilledTarget' and value_bool)
        order by 1, 2, 3, 4""").fetchall()
    # Positions come from the last moment each player was on the map. Iso's ult takes the two
    # duellists to an arena far outside it (the same far-away slot hidden actors are parked in);
    # a kill there is drawn between where the two stood when they were taken.
    kill_positions = con.execute(f"""
        with k as (select time1 as t, word0 as killer, word1 as victim from events where "group" = 'characterDeath'),
             -- several movement rows can share a time_ms; keep one per body and instant so the
             -- as-of join below has a single answer
             mv as (select g, time_ms, pos_x, pos_y from (
                        select character_net_guid as g, time_ms, pos_x, pos_y, row_number() over (
                            partition by character_net_guid, time_ms
                            order by packet_id desc, pos_x, pos_y) as rn
                        from movement
                        where {live_position}
                          and (character_net_guid in (select word0 from events)
                               or character_net_guid in (select word1 from events)))
                    where rn = 1)
        select k.t, k.killer, k.victim, a.pos_x, a.pos_y, b.pos_x, b.pos_y
        from k asof left join mv a on a.g = k.killer and a.time_ms <= k.t
               asof left join mv b on b.g = k.victim and b.time_ms <= k.t
        order by k.t, k.victim, k.killer""").fetchall()
    kills = []
    for t, killer, victim, kx, ky, vx, vy in kill_positions:
        hit = min((h for h in killing_hits if h[1] == victim and abs(h[0] - t) <= 300),
                  key=lambda h: abs(h[0] - t), default=None)
        weapon = None
        if hit and killer != victim:  # a self-death (Clove's ult running out) has no weapon
            # EquippableUsed is the gun or ability in hand; for a projectile or pawn it is empty,
            # so fall back to the actor that dealt the damage.
            weapon = weapon_id(hit[2]) if hit[2] in actor_class else weapon_id(hit[3])
        kills.append({
            "t": t, "round": round_of(t),
            # A kill by something a player controls (a turret, a bot) is that player's kill.
            "killer": player_behind(killer), "victim": subject_of.get(victim),
            "weapon": weapon,
            "kx": None if kx is None else round(kx), "ky": None if ky is None else round(ky),
            "vx": None if vx is None else round(vx), "vy": None if vy is None else round(vy),
        })

    # ---- casts ----------------------------------------------------------------------------
    # The array is delta-replicated: an update carries only the members that changed, and entries
    # shift when a cast is added. Replay the updates into per-index state, then dedupe.
    cast_state, casts, seen = {}, [], set()
    current, pending = None, {}

    def flush():
        if current is None or "CastTime" not in pending:
            return
        t, body, index = current
        state = cast_state.setdefault((body, index), {})
        state.update(pending)
        key = (body, round_of(t), state.get("Slot"), round(state["CastTime"] * 1000))
        if key in seen:
            return
        seen.add(key)
        loc = state.get("CastLocation")
        slot = state.get("Slot")
        casts.append({
            "t": t, "round": key[1], "player": subject_of[body],
            "slot": SLOT_KEYS.get(slot, f"?{slot}"),
            "x": round(loc[0]) if loc else None, "y": round(loc[1]) if loc else None,
        })

    for t, body, name, v_int, v_float, v_str in con.execute(f"""
            select time_ms, actor_net_guid, field_name, value_i64, value_f64, value_str from fields
            where group_path like '%Comp_AbilityStatisticsReplicator_C'
              and field_name like 'AbilityCastsThisRound[%].%' and actor_net_guid in ({body_sql})
            order by time_ms, packet_id, actor_net_guid, field_name""").fetchall():
        matched = CAST_FIELD.match(name)
        if not matched:
            continue
        index, member = int(matched.group(1)), matched.group(2)
        if (t, body, index) != current:
            flush()
            current, pending = (t, body, index), {}
        if member == "CastTime":
            pending[member] = v_float
        elif member == "Slot":
            pending[member] = v_int
        elif member == "CastLocation":
            pending[member] = parse_vec(v_str)
    flush()
    casts.sort(key=lambda c: c["t"])

    # 0.9.1, for the 3D map: each shot of Sova's Hunter's Fury, [charge, fire] on its cast. The laser
    # (Ability_Hunter_X_LaserMulti, its Instigator Sova's body) steps through CurrentState as it is
    # used: a shot charges exactly 1.0 s and fires, so the state followed by another 1.0 s later most
    # often is the charge. Its idle states are the ones it holds as a round starts. The 3D page's
    # exporter (export_abilities3d.py, "fury") reads it the same way.
    lasers = {}
    for guid, in con.execute(f"""
            select distinct actor_net_guid from actors where class_path like '%{FURY_LASER}%'""").fetchall():
        subject = subject_of.get(instigator.get(guid))
        if subject:
            lasers.setdefault(subject, []).append(guid)
    fury_casts = [c for c in casts if c["slot"] == "X" and c["player"] in lasers]
    if fury_casts:
        laser_states = {}
        for guid, t, value in con.execute(f"""
                select actor_net_guid, time_ms, value_i64 from fields
                where field_name = 'CurrentState' and value_i64 is not null
                  and actor_net_guid in ({",".join(str(g) for gs in lasers.values() for g in gs)})
                order by time_ms, packet_id""").fetchall():
            laser_states.setdefault(guid, []).append((t, value))
        for cast in fury_casts:
            best = None
            for guid in lasers[cast["player"]]:
                rows = laser_states.get(guid, [])
                idle = {v for t, v in rows if any(abs(t - s) <= 5 for s in buy_starts)} | {0}
                use = [(t, v) for t, v in rows if cast["t"] - 1500 <= t <= cast["t"] + 15000]
                begin = next((i for i, (t, v) in enumerate(use) if v not in idle), None)
                if begin is None or (best and abs(use[begin][0] - cast["t"]) >= abs(best[0][0] - cast["t"])):
                    continue
                end = next((i for i in range(begin, len(use)) if use[i][1] in idle), len(use))
                best = use[begin:end]
            if not best or abs(best[0][0] - cast["t"]) > 1500:
                continue
            times = sorted({t for t, _ in best})
            after = {}
            for t, value in best:
                later = next((u for u in times if u > t), None)
                if later is not None and abs(later - t - FURY_CHARGE_MS) <= 40:
                    after.setdefault(value, []).append([t, later])
            if after:
                charge = max(after, key=lambda v: (len(after[v]), -after[v][0][0]))
                cast["shots"] = after[charge]
        shot = sum(1 for c in fury_casts if c.get("shots"))
        warnings.append(f"Hunter's Fury: shots read for {shot} of {len(fury_casts)} cast(s)")

    # ---- vitals ---------------------------------------------------------------------------
    # Health and armour over time, from the game's own results. Every damage, heal, decay and
    # round-start reset says what each section it touched was left with. A bought armour is an
    # item with a section of its own; it starts full, and only damage and regeneration change it.
    armor_full = {"LightArmorItem": 25, "HeavyArmorItem": 50, "PlasmaArmorItem": 25}

    def full_armor(guid):
        cls = actor_class.get(guid) or ""
        return next((life for name, life in armor_full.items() if name in cls), None)

    section = {}
    for guid, path, outer in con.execute(f"""
            select net_guid, any_value(path), any_value(outer_net_guid)
            from '{(export / "net_guids.parquet").as_posix()}' group by 1""").fetchall():
        kind = {"HealthDamageSection": "health", "OverhealDamageSection": "over", "ShieldDamageSection": "shield"}.get(path)
        if kind:
            section[guid] = (kind, None)
        elif path == "AttachedDamageSection" and full_armor(outer) is not None:
            section[guid] = ("armor", outer)

    changes = []  # (t, order, what, ...)
    pending_change, order = {}, 0
    for t, body, name, as_int, as_float in con.execute(f"""
            select time_ms, actor_net_guid, field_name, value_i64, value_f64
            from read_parquet('{(export / "fields.parquet").as_posix()}', file_row_number=true)
            where group_path like '%DamageableComponent_ClassNetCache'
              and (field_name like '%].ChangedComponent' or field_name like '%].LifeResult')
              and actor_net_guid in ({body_sql})
            order by file_row_number""").fetchall():
        # An array member's two fields arrive together, in either order.
        prefix, leaf = name.rsplit(".", 1)
        held = pending_change.setdefault((body, prefix), {})
        held[leaf] = as_int if leaf == "ChangedComponent" else as_float
        if len(held) == 2:
            kind, item = section.get(held["ChangedComponent"], (None, None))
            if kind and held["LifeResult"] is not None:
                order += 1
                changes.append((t, order, "life", subject_of[body], kind, item, held["LifeResult"]))
            del pending_change[(body, prefix)]
    for t, item, value in con.execute("""
            select time_ms, actor_net_guid, value_f64 from fields
            where field_name = 'MulticastNotifySetLife.NewLife' and value_f64 is not null
            order by time_ms, packet_id""").fetchall():
        if full_armor(item) is not None:
            order += 1
            changes.append((t, order, "set", None, None, item, value))
    armors = [g for g in actor_class if full_armor(g) is not None]
    if armors:
        for t, item, owner in con.execute(f"""
                select time_ms, actor_net_guid, value_i64 from fields
                where field_name = 'Owner' and value_i64 is not null
                  and actor_net_guid in ({",".join(str(g) for g in armors)})
                order by time_ms, packet_id""").fetchall():
            order += 1
            changes.append((t, order, "own", subject_of.get(owner), None, item, None))
        for t, item in con.execute(f"""
                select time_ms, actor_net_guid from actors
                where event = 'close' and actor_net_guid in ({",".join(str(g) for g in armors)})""").fetchall():
            order += 1
            changes.append((t, order, "own", None, None, item, None))
    changes.sort(key=lambda change: (change[0], change[1]))

    vitals = {s: [] for s in subjects}
    state = {s: {"health": 100.0, "over": 0.0, "shield": 0.0, "item": None} for s in subjects}
    item_life, item_owner = {}, {}

    def note(subject, t):
        now = state[subject]
        armor = now["shield"] + (item_life.get(now["item"], 0.0) if now["item"] is not None else 0.0)
        row = [t, round(now["health"] + now["over"]), round(armor)]
        rows = vitals[subject]
        if rows and rows[-1][1:] == row[1:]:
            return
        if rows and rows[-1][0] == t:
            rows[-1] = row
        else:
            rows.append(row)

    for t, _, what, subject, kind, item, value in changes:
        if what == "life":
            if subject not in state:
                continue
            if kind == "armor":
                item_life[item] = value
                state[subject]["item"] = item
                item_owner[item] = subject
            else:
                state[subject][kind] = value
            note(subject, t)
        elif what == "set":
            item_life[item] = value
            if item_owner.get(item) in state:
                note(item_owner[item], t)
        else:  # the item changed hands, or was removed
            before = item_owner.get(item)
            if before and state[before]["item"] == item:
                state[before]["item"] = None
                note(before, t)
            item_owner[item] = subject
            if subject in state:
                item_life.setdefault(item, float(full_armor(item)))
                state[subject]["item"] = item
                note(subject, t)

    # ---- kits -----------------------------------------------------------------------------
    # What each player has left: the game's own count of each ability's charges, by key, and their
    # ultimate points. Three components hold the count (Equipment Charge, Signature Ability Resource
    # for kill resets, Ammo for Headhunter), guns use the last: only `Ability_` controllers count.
    # A controller the table does not know is left out and named in the warnings.
    kits, unkeyed = {}, set()
    for guid, t, value in con.execute("""
            select actor_net_guid, time_ms, value_i64 from fields
            where field_name = 'AuthResourceAmount' and value_i64 is not null
            order by time_ms, packet_id""").fetchall():
        cls = (actor_class.get(guid) or "").removeprefix("Default__")
        if not cls.startswith("Ability_"):
            continue
        name = cls.removeprefix("Ability_").removesuffix("_C")
        keys = ABILITY_KEYS.get(name)
        if keys is None:
            if not name.startswith("Rift_Passive"):
                unkeyed.add(name)
            continue
        subject = subject_of.get(instigator.get(guid))
        if subject:
            for key in keys:
                kits.setdefault(subject, {}).setdefault(key, []).append([t, value])
    if unkeyed:
        warnings.append(f"ability controllers with no key: {', '.join(sorted(unkeyed))}")
    for state, t, value in con.execute("""
            select actor_net_guid, time_ms, value_i64 from fields
            where field_name = 'NumUltimatePoints' and value_i64 is not null
            order by time_ms, packet_id""").fetchall():
        subject = state_subject.get(state)
        if subject:
            kits.setdefault(subject, {}).setdefault("X", []).append([t, value])
    code_of = {}
    for body, subject in subject_of.items():
        code = (actor_class.get(body) or "").removeprefix("Default__").split("_")[0].lower()
        if code:
            code_of[subject] = code
    for subject, kit in kits.items():
        for key, rows in list(kit.items()):
            rows.sort(key=lambda row: row[0])
            kit[key] = [row for i, row in enumerate(rows) if i == 0 or rows[i - 1][1] != row[1]]
        points = kit.get("X")
        if points:
            # The points held when a cast of the ultimate took them to zero.
            used = [c["t"] for c in casts if c["player"] == subject and c["slot"] == "X"]
            spent = [a[1] for a, b in zip(points, points[1:])
                     if b[1] == 0 and a[1] > 0 and any(abs(t - b[0]) <= 3000 for t in used)]
            cost = max(spent) if spent else ULT_POINTS.get(code_of.get(subject, ""))
            if cost:
                kit["cost"] = cost

    # ---- effects and carriers (from vrfkit's derived tables) --------------------------------
    effects, carriers = [], []
    taken = set()  # (actor guid, open ms) of every effect row already in
    effects_path = derived / "active_effects.parquet"
    if effects_path.exists():
        for guid, cls, kind, agent, x, y, start, end in con.execute(f"""
                select actor_net_guid, class_path, effect_type, agent, spawn_x, spawn_y, open_ms, close_ms
                from '{effects_path.as_posix()}' order by open_ms, actor_net_guid""").fetchall():
            taken.add((guid, start))
            effects.append({
                "start": start, "end": end, "kind": kind, "agent": agent or None,
                "cls": cls.rsplit(".", 1)[-1], "x": round(x), "y": round(y),
                "owner": subject_of.get(instigator.get(guid)), "_guid": guid,
            })
    else:
        warnings.append(f"{effects_path.name} not found; effects are empty")

    # vrfkit's extractor keeps only classes whose path names a smoke, a wall, a trap, fire...;
    # Sova's ExplosiveBolt and SonarBolt, Raze's grenades, KAY/O's knife match none of those words.
    # Every other actor an ability puts in the world (under /Game/Characters/<agent>/) is added
    # here, each open paired with the close after it, as the extractor pairs them.
    added = 0
    open_rows = {}
    for guid, t, event, path, x, y in con.execute("""
            select actor_net_guid, time_ms, event, class_path, spawn_x, spawn_y from actors
            where event in ('open', 'close') and class_path like '/Game/Characters/%'
            order by actor_net_guid, time_ms, packet_id""").fetchall():
        leaf = path.rsplit("/", 1)[-1].split(".", 1)[0]
        if not leaf.lower().startswith(ABILITY_ACTOR_PREFIXES):
            continue
        if event == "open":
            if guid in open_rows:  # reopened before closing: the first stays open-ended
                rest = open_rows.pop(guid)
                if (guid, rest[0]) not in taken:
                    effects.append(rest[1] | {"end": None})
                    added += 1
            if x is None or y is None:
                continue
            open_rows[guid] = (t, {
                "start": t, "end": None, "kind": "other", "agent": path.split("/")[3] or None,
                "cls": path.rsplit(".", 1)[-1], "x": round(x), "y": round(y),
                "owner": subject_of.get(instigator.get(guid)), "_guid": guid,
            })
        elif guid in open_rows:
            start, row = open_rows.pop(guid)
            if (guid, start) not in taken:
                effects.append(row | {"end": t})
                added += 1
    for guid, (start, row) in open_rows.items():
        if (guid, start) not in taken:
            effects.append(row)
            added += 1
    effects.sort(key=lambda e: (e["start"], e["cls"], e["x"], e["y"]))
    if added:
        warnings.append(f"{added} ability actor(s) added beyond vrfkit's active effects")

    # Shapes and paths, as [t, x, y] rows inside the effect's life:
    # - `points`: what a wall is built of, each point as the game adds it (Harbor's High Tide
    #   anchors, Viper's and Phoenix's screen points, Neon's tunnel points).
    # - `track`: where a projectile or a pawn went (its replicated movement), one sample per
    #   TRACK_MS at most, and the last one always.
    by_guid = {}
    for effect in effects:
        by_guid.setdefault(effect["_guid"], []).append(effect)

    def owning(guid, t):
        """The effect row of that actor alive at t."""
        for effect in by_guid.get(guid, ()):
            if effect["start"] <= t and (effect["end"] is None or t <= effect["end"]):
                return effect
        return None

    point_rows = 0
    for guid, t, value in con.execute(f"""
            select actor_net_guid, time_ms, value_str from fields
            where field_name in ({",".join(f"'{name}'" for name in WALL_POINT_FIELDS)}) and value_str is not null
            order by time_ms, packet_id""").fetchall():
        effect = owning(guid, t)
        vec = parse_vec(value)
        if effect is None or not vec:
            continue
        effect.setdefault("points", []).append([t, round(vec[0]), round(vec[1])])
        point_rows += 1

    moving = [g for g, rows in by_guid.items()
              if any(r["cls"].lower().startswith(("projectile_", "pawn_")) for r in rows)]
    track_rows = 0
    if moving:
        last = {}
        for guid, t, value in con.execute(f"""
                select actor_net_guid, time_ms, value_str from fields
                where field_name = 'ReplicatedMovement' and value_str is not null
                  and actor_net_guid in ({",".join(str(g) for g in moving)})
                order by time_ms, packet_id""").fetchall():
            effect = owning(guid, t)
            if effect is None:
                continue
            location = (json.loads(value).get("location") or {})
            if location.get("x") is None or location.get("y") is None:
                continue
            sample = [t, round(location["x"]), round(location["y"])]
            track = effect.setdefault("track", [])
            if track and t - track[-1][0] < TRACK_MS:
                last[id(effect)] = sample  # held back: kept only if it turns out to be the last
                continue
            track.append(sample)
            last.pop(id(effect), None)
            track_rows += 1
        for effect in effects:
            held = last.get(id(effect))
            if held and effect.get("track") and held[0] > effect["track"][-1][0]:
                effect["track"].append(held)
                track_rows += 1
    # Thrown on a precalculated path, the actor sends no movement; the game still says where it pops.
    for guid, t, value in con.execute("""
            select actor_net_guid, time_ms, value_str from fields
            where field_name = 'MulticastTriggerExplodeIndicator.IndicatorLocation' and value_str is not null
            order by time_ms, packet_id""").fetchall():
        effect = owning(guid, t)
        vec = parse_vec(value)
        if effect is None or not vec or not effect["cls"].lower().startswith("projectile_"):
            continue
        if len(effect.get("track", [])) < 2:
            effect["track"] = [[effect["start"], effect["x"], effect["y"]], [t, round(vec[0]), round(vec[1])]]
            track_rows += 2
    # 0.9.0, for the 3D map: how high each effect is, and what a thrown thing really did.
    effect_guids = ",".join(str(g) for g in by_guid) or "0"
    spawned = {}
    for guid, t, z, pitch, yaw, roll in con.execute(f"""
            select actor_net_guid, time_ms, spawn_z, spawn_pitch, spawn_yaw, spawn_roll from actors
            where event = 'open' and spawn_z is not null and actor_net_guid in ({effect_guids})
            order by actor_net_guid, time_ms""").fetchall():
        spawned.setdefault(guid, []).append((t, z, pitch, yaw, roll))
    raised = 0
    for effect in effects:
        rows = spawned.get(effect["_guid"])
        if not rows:
            continue
        _, z, pitch, yaw, roll = min(rows, key=lambda row: abs(row[0] - effect["start"]))
        effect["z"] = round(z)
        turn = [round(v or 0, 1) for v in (pitch, yaw, roll)]
        if any(turn):
            effect["rot"] = turn
        raised += 1

    # `flight`: every replicated sample of a projectile, with its velocity, so the 3D map can draw its
    # arc and bounces. vrfkit leaves some classes' rows unread (Cypher's Cyber Cage); their bits are read here.
    thrown = [g for g, rows in by_guid.items() if any(r["cls"].lower().startswith("projectile_") for r in rows)]
    flight_rows = 0
    if thrown:
        for guid, t, value, raw, count in con.execute(f"""
                select actor_net_guid, time_ms, value_str, raw_bits, bit_count from fields
                where field_name = 'ReplicatedMovement' and actor_net_guid in ({",".join(str(g) for g in thrown)})
                order by time_ms, packet_id""").fetchall():
            effect = owning(guid, t)
            if effect is None:
                continue
            moved = json.loads(value) if value else rep_movement(raw, count)
            loc, vel = (moved or {}).get("location"), (moved or {}).get("linear_velocity")
            if not loc or not vel or None in (loc.get("x"), loc.get("y"), loc.get("z")):
                continue
            row = [t, round(loc["x"]), round(loc["y"]), round(loc["z"]),
                   round(vel.get("x") or 0), round(vel.get("y") or 0), round(vel.get("z") or 0)]
            flight = effect.setdefault("flight", [])
            if flight and flight[-1][0] == t:
                flight[-1] = row  # two in one instant: the later one wins
            else:
                flight.append(row)
                flight_rows += 1

    # Where a thrown thing stuck or goes off (the game's explode indicator), and its turn on what it stuck to.
    for guid, t, name, value in con.execute(f"""
            select actor_net_guid, time_ms, field_name, value_str from fields
            where field_name in ('MulticastTriggerExplodeIndicator.IndicatorLocation', 'RotationOffset')
              and value_str is not null and actor_net_guid in ({effect_guids})
            order by time_ms, packet_id""").fetchall():
        effect = owning(guid, t)
        nums = [float(x) for x in value.replace("rot(", "").strip("()").split(",") if x.strip()]
        if effect is None or len(nums) != 3:
            continue
        if name == "RotationOffset":
            effect.setdefault("stuckRot", [round(v, 1) for v in nums])
        else:
            effect.setdefault("pop", [t, round(nums[0]), round(nums[1]), round(nums[2])])

    # A zone's radius (Cypher's cage: RuntimeRadius, cm), sent as a float vrfkit may leave unread.
    for guid, t, raw, as_float in con.execute(f"""
            select actor_net_guid, time_ms, raw_bits, value_f64 from fields
            where field_name = 'RuntimeRadius' and actor_net_guid in ({effect_guids})
            order by time_ms, packet_id""").fetchall():
        effect = owning(guid, t)
        if effect is None or "radius" in effect:
            continue
        if as_float is None and raw is not None and len(bytes(raw)) >= 4:
            as_float = struct.unpack("<f", bytes(raw)[:4])[0]
        if as_float:
            effect["radius"] = round(as_float)

    # When a camera or a drone was looked through, [from, to] (to null while still on).
    for guid, t, on in con.execute(f"""
            select actor_net_guid, time_ms, value_bool from fields
            where field_name = 'Possessed' and value_bool is not null and actor_net_guid in ({effect_guids})
            order by time_ms, packet_id""").fetchall():
        effect = owning(guid, t)
        if effect is None:
            continue
        spans = effect.setdefault("possessed", [])
        if on and (not spans or spans[-1][1] is not None):
            spans.append([t, None])
        elif not on and spans and spans[-1][1] is None:
            spans[-1][1] = t
    for effect in effects:
        if effect.get("possessed") == []:
            del effect["possessed"]

    # The player a dart stuck to (Cypher's Spycam), and when a thing last took damage (a Boom Bot shot
    # down, or one that ran out).
    for guid, t, target in con.execute(f"""
            select actor_net_guid, time_ms, value_i64 from fields
            where field_name = 'Target' and value_i64 > 0 and actor_net_guid in ({effect_guids})
            order by time_ms, packet_id""").fetchall():
        effect = owning(guid, t)
        if effect is not None and "target" not in effect and subject_of.get(target):
            effect["target"] = subject_of[target]
    for guid, t in con.execute(f"""
            select actor_net_guid, max(time_ms) from fields
            where field_name = 'MulticastNotifyDamage_Point.bAliveAfterDamage' and actor_net_guid in ({effect_guids})
            group by 1""").fetchall():
        for effect in by_guid.get(guid, ()):
            if effect["start"] <= t and (effect["end"] is None or t <= effect["end"] + 50):
                effect["lastHit"] = t

    for effect in effects:
        del effect["_guid"]
    warnings.append(f"{point_rows} wall point(s), {track_rows} track sample(s) on effects")
    warnings.append(f"3D: {raised} of {len(effects)} effect(s) with a height, {flight_rows} flight sample(s) "
                    f"on {sum(1 for e in effects if e.get('flight'))} projectile(s)")
    carrier_path = derived / "spike_carrier.parquet"
    if carrier_path.exists():
        for start, end, subject in con.execute(f"""
                select from_ms, to_ms, carrier_subject from '{carrier_path.as_posix()}'
                where carrier_subject is not null order by from_ms, to_ms""").fetchall():
            carriers.append({"from": start, "to": end, "player": subject})
    else:
        warnings.append(f"{carrier_path.name} not found; spike carriers are empty")

    # ---- blinds ---------------------------------------------------------------------------
    # Who was really blinded, as [start, end]: the game's own record on each body, plus nearsight
    # (Paranoia, Leer), which only the cast statistics name, each target with how long.
    blinds, running = {}, {}
    for guid, t, value in con.execute("""
            select actor_net_guid, time_ms, value_f64 from fields
            where field_name = 'LongestActiveBlindDuration' and value_f64 is not null
            order by time_ms, packet_id""").fetchall():
        subject = subject_of.get(guid)
        if subject is None:
            continue
        window = running.get(subject)
        if value > 0:
            end = t + round(value * 1000)
            if window:
                window[1] = max(window[1], end)
            else:
                running[subject] = window = [t, end]
                blinds.setdefault(subject, []).append(window)
        elif window:
            window[1] = t
            del running[subject]

    sources = {}
    for effect in effects:
        if effect["cls"] in NEARSIGHT_SOURCES and effect["owner"]:
            sources.setdefault(effect["owner"], []).append(effect["start"])
    stats, targets = {}, {}
    for t, body, name, v_int, v_float, v_str in con.execute(f"""
            select time_ms, actor_net_guid, field_name, value_i64, value_f64, value_str from fields
            where group_path like '%Comp_AbilityStatisticsReplicator_C'
              and field_name like 'AbilityCastsThisRound[%].Effects[%' and actor_net_guid in ({body_sql})
            order by time_ms, packet_id""").fetchall():
        matched = EFFECT_STAT.match(name)
        if matched:
            stats.setdefault((body, matched.group(1), matched.group(2)), []).append((t, v_str))
            continue
        matched = EFFECT_TARGET.match(name)
        if matched:
            row = targets.setdefault((t, body) + matched.groups()[:3], {})
            row[matched.group(4)] = v_int if matched.group(4) == "AffectedPlayer" else v_float
    last_seconds, seen_near = {}, set()
    for (t, body, cast, entry, slot), row in sorted(targets.items(), key=lambda item: item[0][0]):
        key = (body, cast, entry, slot)
        if "Value" in row:
            last_seconds[key] = row["Value"]
        if "AffectedPlayer" not in row:
            continue
        said = [name for at, name in stats.get((body, cast, entry), ()) if at <= t + 500]
        owner = subject_of.get(body)
        target = state_subject.get(row["AffectedPlayer"])
        if not said or said[-1] not in NEARSIGHT_STATS or not owner or not target:
            continue
        # The array is sent again when casts shift: only what a nearsight really just went off for.
        source = next((s for s in sources.get(owner, ()) if s <= t <= s + NEARSIGHT_AFTER_MS), None)
        if source is None or (target, source) in seen_near:
            continue
        seen_near.add((target, source))
        blinds.setdefault(target, []).append([t, t + round(last_seconds.get(key, 2.0) * 1000)])
    for subject, windows in list(blinds.items()):
        kept = sorted(w for w in windows if w[1] - w[0] >= BLIND_MIN_MS)
        if kept:
            blinds[subject] = kept
        else:
            del blinds[subject]

    # ---- reveals ---------------------------------------------------------------------------
    # Every body of a team carries the list of the enemy bodies the team is shown
    # (ShooterCharacterVisionComponent.VisibleCharacterOverrides). The game sends it as a change:
    # the list's length, then only the entries that changed, each as its 1-based position, two
    # bytes, the body's net guid and a 0, ended by a 0 position (all packed ints). Kept: what a
    # Recon Bolt's wave showed, [start, end].
    team_by_subject = {p["subject"]: p["team"] for p in players}

    def packed(data, at):
        value, shift = 0, 0
        while at < len(data):
            byte = data[at]
            at += 1
            value |= (byte >> 1) << shift
            shift += 7
            if not byte & 1:
                break
        return value, at

    def apply(entries, raw):
        """The list after one change; None when the bytes do not read as one."""
        data = bytes(raw or b"")
        if not data:
            return None
        length, at = packed(data, 0)
        entries = (entries + [None] * length)[:length]
        while at < len(data):
            index, at = packed(data, at)
            if index == 0:
                return entries
            if at + 2 > len(data) or index > length:
                return None
            at += 2  # property size, 32 bits
            guid, at = packed(data, at)
            _, at = packed(data, at)
            entries[index - 1] = guid
        return None

    def place(subject, t):
        rows = by_player.get(subject) or []
        at = bisect.bisect_right([row[0] for row in rows], t) - 1
        return (rows[at][1], rows[at][2]) if at >= 0 else None

    pings = [e for e in effects if e["cls"] == SONAR_PING and e["owner"] in team_by_subject]
    shown, opened, reveals, lists, unread = {}, {}, {}, {}, 0
    all_reveals = {}  # 0.9.0: every window, whatever showed it
    for t, guid, raw in con.execute("""
            select time_ms, actor_net_guid, raw_bits from fields
            where field_name = 'VisibleCharacterOverrides' order by time_ms, packet_id""").fetchall():
        viewer = subject_of.get(guid)
        if viewer is None:
            continue
        entries = apply(lists.get(guid, []), raw)
        if entries is None:
            unread += 1
            continue
        lists[guid] = entries
        side = team_by_subject.get(viewer)
        now = {subject_of[g] for g in entries if g in subject_of and team_by_subject.get(subject_of[g]) not in (None, side)}
        before = shown.get(side, set())
        for subject in now - before:
            opened[(side, subject)] = t
        for subject in before - now:
            start = opened.pop((side, subject), None)
            if start is None:
                continue
            window = [start, t, None]
            all_reveals.setdefault(subject, []).append(window)
            where = place(subject, start)
            if where is None:
                continue
            for ping in pings:
                if team_by_subject[ping["owner"]] != side or not ping["start"] - 200 <= start <= ping["start"] + 2500:
                    continue
                distance = math.hypot(where[0] - ping["x"], where[1] - ping["y"])
                if distance <= SONAR_RADIUS_CM + 200 and abs(start - ping["start"] - distance / SONAR_CM_PER_MS) <= SONAR_LAG_MS:
                    reveals.setdefault(subject, []).append([start, min(t, start + SONAR_REVEAL_MAX_MS)])
                    window[2] = "recon"
                    break
        shown[side] = now
    for windows in reveals.values():
        windows.sort()
    warnings.append(f"{sum(len(w) for w in reveals.values())} Recon Bolt reveal(s) from {len(pings)} wave(s)"
                    + (f"; {unread} vision update(s) not read" if unread else ""))

    # What showed the rest: a Spycam dart or an Owl Drone dart on that player, a Neural Theft or a
    # Haunt eye of the other team, a Cyber Cage of the other team going up around them, a Trapwire of
    # the other team they crossed, or a blip at their own cast (Chamber's Rendezvous). What none of
    # these explains stays null.
    def on(effect, start):
        return effect["start"] - 300 <= start <= (effect["end"] if effect["end"] is not None else math.inf)

    # A Trapwire is two actors, one at each end of the wire. Across the 82 matches of 2026-12-09 a
    # trip's reveal (about 1 s) starts with the player within 1.5 m of the wire's line (199 of them;
    # the next nearest was 3.5 m off), so the player's samples from half a second before the reveal
    # to just after it are measured against every live wire of the other team.
    wire_ends = [e for e in effects if "Gumshoe" in e["cls"] and e["cls"].endswith(TRAPWIRE_END)]
    wires = []
    for anchor in effects:
        if "Gumshoe" not in anchor["cls"] or not anchor["cls"].endswith(TRAPWIRE_ANCHOR) \
                or anchor["owner"] not in team_by_subject:
            continue
        other = next((e for e in wire_ends
                      if e["owner"] == anchor["owner"] and abs(e["start"] - anchor["start"]) <= 100), None)
        if other is not None:
            wires.append((anchor, other))

    def tripped(subject, side, start):
        rows = by_player.get(subject) or []
        times = [row[0] for row in rows]
        near = rows[max(0, bisect.bisect_left(times, start - 500) - 1):bisect.bisect_right(times, start + 300)]
        for a, b in wires:
            if team_by_subject[a["owner"]] == side \
                    or not a["start"] <= start <= (a["end"] if a["end"] is not None else math.inf) + 300:
                continue
            dx, dy = b["x"] - a["x"], b["y"] - a["y"]
            length = dx * dx + dy * dy
            for row in near:
                u = 0 if length == 0 else max(0, min(1, ((row[1] - a["x"]) * dx + (row[2] - a["y"]) * dy) / length))
                if math.hypot(row[1] - a["x"] - u * dx, row[2] - a["y"] - u * dy) > TRAPWIRE_CM:
                    continue
                if len(row) > 6 and row[6] is not None and a.get("z") is not None and b.get("z") is not None \
                        and abs(row[6] - (a["z"] + u * (b["z"] - a["z"]))) > TRAPWIRE_Z_CM:
                    continue
                return True
        return False

    darts = [e for e in effects if DART_TAG in e["cls"] and e.get("target")]
    drones = [e for e in effects if DRONE_DART in e["cls"] and e.get("target")]
    hats = [e for e in effects if THEFT_HAT in e["cls"] and e["owner"] in team_by_subject]
    eyes = [e for e in effects if HAUNT_EYE in e["cls"] and e["owner"] in team_by_subject]
    cages = [e for e in effects if CAGE_ZONE in e["cls"] and e["owner"] in team_by_subject]
    own_casts = {}
    for cast in casts:
        own_casts.setdefault(cast["player"], []).append(cast["t"])
    for subject, windows in all_reveals.items():
        side = team_by_subject.get(subject)
        for window in windows:
            start, end = window[0], window[1]
            if window[2]:
                continue
            where = place(subject, start)
            if any(d["target"] == subject and on(d, start) for d in darts):
                window[2] = "dart"
            elif any(d["target"] == subject and on(d, start) for d in drones):
                window[2] = "drone"
            elif any(team_by_subject[h["owner"]] != side and h["start"] <= start <= h["start"] + THEFT_REVEAL_MS
                     for h in hats):
                window[2] = "theft"
            elif any(team_by_subject[e["owner"]] != side and on(e, start) for e in eyes):
                window[2] = "haunt"
            elif where is not None and any(
                    team_by_subject[c["owner"]] != side and c["start"] <= start <= c["start"] + CAGE_UP_MS
                    and math.hypot(where[0] - c["x"], where[1] - c["y"]) <= (c.get("radius") or 0) + 50
                    for c in cages):
                window[2] = "cage"
            elif end - start <= BLIP_MS and any(-300 <= t - start <= 1300 for t in own_casts.get(subject, ())):
                window[2] = "self"
            elif tripped(subject, side, start):  # after "self": a trip's reveal lasts about 1 s
                window[2] = "trapwire"
        windows.sort(key=lambda w: (w[0], w[1]))
    by_source = {}
    for windows in all_reveals.values():
        for window in windows:
            by_source[window[2] or "other"] = by_source.get(window[2] or "other", 0) + 1
    warnings.append(f"{sum(by_source.values())} reveal(s) in all: "
                    + ", ".join(f"{n} {source}" for source, n in sorted(by_source.items())))

    # ---- write ----------------------------------------------------------------------------
    bundle = {
        "schema": SCHEMA,
        "parser": {"vrfkit": args.vrfkit_ref, "reducer": REDUCER_VERSION},
        "match": match,
        "players": players,
        "rounds": rounds,
        "weapons": weapons,
        "tracks": {"hz": args.hz, "fields": ["t", "x", "y", "yaw", "alive", "weapon", "z", "pitch"], "byPlayer": by_player},
        "kills": kills,
        "casts": casts,
        "effects": effects,
        "spike": {"carriers": carriers, "plants": spike_plants, "defuses": spike_defuses},
        "pawns": {"fields": ["t", "x", "y", "yaw", "z", "pitch"], "items": pawns},
        "kits": kits,
        "vitals": vitals,
        "blinds": blinds,
        "reveals": reveals,
        "allReveals": all_reveals,
    }
    raw = json.dumps(bundle, separators=(",", ":")).encode("utf-8")
    bundle_path = out_dir / f"minimap.v{SCHEMA}.json.gz"
    with open(bundle_path, "wb") as handle:
        with gzip.GzipFile(fileobj=handle, mode="wb", compresslevel=9, mtime=0) as zipped:
            zipped.write(raw)

    ally_wins = sum(r["winner"] == "ALLY" for r in rounds)
    report = [
        f"bundle        {bundle_path}",
        f"schema        {SCHEMA}  reducer {REDUCER_VERSION}  vrfkit {args.vrfkit_ref}",
        f"match         {match['matchId']}  {match['mapUrl']}  {match['build']}  {match['recordedAt']}",
        f"size          {len(raw):,} bytes json, {bundle_path.stat().st_size:,} bytes gzipped",
        f"players       {len(players)}",
        f"rounds        {len(rounds)}  (ALLY {ally_wins} - {len(rounds) - ally_wins} ENEMY)",
        f"track samples {sum(len(v) for v in by_player.values()):,} at {args.hz} Hz",
        f"kills         {len(kills)}  ({sum(k['weapon'] is not None for k in kills)} with a weapon)",
        f"casts         {len(casts)}",
        f"effects       {len(effects)}",
        f"plants        {len(spike_plants)}  defuses {len(spike_defuses)}  carrier intervals {len(carriers)}",
        f"pawns         {len(pawns)}  ({sum(len(p['samples']) for p in pawns):,} samples)",
        f"weapons       {len(weapons)} classes, {sum(w['name'] is not None for w in weapons)} named",
        f"warnings      {len(warnings)}",
        *[f"  - {w}" for w in warnings],
    ]
    (out_dir / "bundle-report.txt").write_text("\n".join(report) + "\n", encoding="utf-8")
    print("\n".join(report))


if __name__ == "__main__":
    main()
