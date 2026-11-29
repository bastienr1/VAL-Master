import ArtSlot from '../ArtSlot'
import { HERO_GRADIENT } from '../home/HomeHero'
import { SLOT_KEYS } from '../../lib/artSlots'

/**
 * The band above the editor (docs/plays-editor-v2.md §2.33), the Line-ups
 * banner's sibling: the name, what the board is for, and the tagline. Its
 * picture is the "Strategizer banner" art slot, set from the home page's art
 * manager; until one is set it wears the app's own gradient.
 */
export default function StrategizerBanner() {
  return (
    <ArtSlot slotKey={SLOT_KEYS.strategizerHero} scrim="left" gradientFallback={HERO_GRADIENT} className="rounded-xl border border-bg-elevated">
      <div className="relative px-5 sm:px-6 py-3 min-h-[76px] flex items-center justify-between gap-6">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-baseline gap-x-3 leading-none">
            <span className="font-display italic font-extrabold uppercase text-4xl tracking-wide text-text-primary drop-shadow">Strategizer</span>
            <span aria-hidden="true" className="font-display italic font-extrabold text-2xl text-val-red">/</span>
            <span className="font-heading font-semibold uppercase text-sm tracking-[0.3em] text-text-secondary">Dual mode canvas</span>
          </h1>
          <p className="mt-1.5 text-sm text-text-secondary truncate">Plan strats step by step, and replay your matches on the same board.</p>
        </div>
        <p aria-hidden="true" className="hidden md:block shrink-0 -rotate-3 font-display italic font-bold uppercase text-lg leading-[1.05] text-text-primary text-right drop-shadow">
          Plan.
          <br />
          Practice.
          <br />
          <span className="text-val-red">Execute.</span>
        </p>
      </div>
    </ArtSlot>
  )
}
