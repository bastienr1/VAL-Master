import { useEffect } from 'react'
import { BrowserRouter, Navigate, Routes, Route, useParams } from 'react-router-dom'
import CheckIn from './pages/CheckIn'
import Debrief from './pages/Debrief'
import TacticalReads from './pages/TacticalReads'
import Dashboard from './pages/Dashboard'
import Home from './pages/Home'
import MatchLibrary from './pages/MatchLibrary'
import VodReview from './pages/VodReview'
import MatchReport from './pages/MatchReport'
import Login from './pages/Login'
import Settings from './pages/Settings'
import PlaybookIndex from './pages/PlaybookIndex'
import PlaybookReader from './pages/PlaybookReader'
import PlaysIndex from './pages/PlaysIndex'
import PlayDesigner from './pages/PlayDesigner'
import LineupFlashcards from './pages/LineupFlashcards'
import LineupLibrary from './pages/LineupLibrary'
import Lineups from './pages/Lineups'
import ProStudyLibrary from './pages/ProStudyLibrary'
import SavedDrills from './pages/SavedDrills'
import ProStudyReview from './pages/ProStudyReview'
import WeeklyPlan from './pages/WeeklyPlan'
import Improve from './pages/Improve'
import MapIndex from './pages/MapIndex'
import MapHub from './pages/MapHub'
import AppShell from './components/AppShell'
import { useSession } from './lib/auth'
import { migrateLegacyLocalLinks } from './lib/mapFundamentals'
import { loadGameContent } from './lib/gameContent'

// Warm the registry as early as possible so name→UUID resolution is ready by
// the time Home or the Match Library renders legacy rows that have no
// map_id/agent_id.
loadGameContent().catch(err => {
  console.warn('[gameContent] initial load failed — images will fall back to placeholders', err)
})

/** `/plays/lineups/:id` was a line-up's address before the library took the root: it leads to the board. */
function LineupLink() {
  const { id } = useParams()
  return <Navigate to={`/plays/lineups/board/${id ?? ''}`} replace />
}

function App() {
  const { user, loading } = useSession()

  useEffect(() => {
    if (!user) return
    // One-time lift of the old per-device links into Supabase.
    migrateLegacyLocalLinks().catch(err => {
      console.warn('[mapFundamentals] migration failed', err)
    })
  }, [user])

  if (loading) {
    return (
      <div className="min-h-screen bg-bg-primary flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-val-cyan border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (!user) {
    return <Login />
  }

  return (
    <BrowserRouter>
      <AppShell>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/matches" element={<MatchLibrary />} />
          <Route path="/maps" element={<MapIndex />} />
          <Route path="/maps/:slug" element={<MapHub />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/review/:matchId" element={<VodReview />} />
          <Route path="/report/:matchId" element={<MatchReport />} />
          <Route path="/analytics" element={<Dashboard />} />
          <Route path="/playbook" element={<PlaybookIndex />} />
          <Route path="/playbook/:slug" element={<PlaybookReader />} />
          <Route path="/plays" element={<PlaysIndex />} />
          {/* The page is called the Strategizer; its addresses stay under /plays. */}
          <Route path="/strategizer" element={<Navigate to="/plays" replace />} />
          {/* Static before the param route: /plays/new is the blank designer, not a play id. */}
          <Route path="/plays/lineups" element={<LineupLibrary />} />
          <Route path="/plays/lineups/board/:id?" element={<Lineups />} />
          <Route path="/plays/lineups/flashcards" element={<LineupFlashcards />} />
          {/* A line-up's first address, before the library took the root. */}
          <Route path="/plays/lineups/:id" element={<LineupLink />} />
          <Route path="/plays/new" element={<PlayDesigner />} />
          <Route path="/plays/:id" element={<PlayDesigner />} />
          <Route path="/study" element={<ProStudyLibrary />} />
          {/* Static before the param route: /study/drills is a page, not a review id. */}
          <Route path="/study/drills" element={<SavedDrills />} />
          <Route path="/study/:id" element={<ProStudyReview />} />
          <Route path="/plan" element={<WeeklyPlan />} />
          <Route path="/improve" element={<Improve />} />
          {/* Preserved legacy routes — accessible via direct URL */}
          <Route path="/checkin" element={<CheckIn />} />
          <Route path="/tactical" element={<TacticalReads />} />
          <Route path="/debrief" element={<Debrief />} />
        </Routes>
      </AppShell>
    </BrowserRouter>
  )
}

export default App
