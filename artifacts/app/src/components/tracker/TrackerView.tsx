import StatsJournal from "./StatsJournal";
import { useAuth } from "@/hooks/useAuth";
import { useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useTrackerEntries, getTodayTotal, getLast7DaysTotal, getAllTimeTotal, getStreakDays } from "@/hooks/useTrackerEntries";
import { useUserSettings } from "@/hooks/useUserSettings";
import TrackerStatCard from "@/components/TrackerStatCard";
import TrackerInputModal from "@/components/TrackerInputModal";
import TrackerOverviewBar from "@/components/TrackerOverviewBar";
import TrackerRecentLog from "@/components/TrackerRecentLog";
import TrackerCalendar from "@/components/TrackerCalendar";
import TrackerDetailedStats from "@/components/TrackerDetailedStats";
import TrackerActivityPulse from "@/components/TrackerActivityPulse";
import TrackerWatchView from "@/components/TrackerWatchView";
import TrackerAchievements from "@/components/TrackerAchievements";
import TrackerMilestoneModal from "@/components/TrackerMilestoneModal";
import ComputerTime from "./ComputerTime";
import { useTrackerXp } from "@/hooks/useTrackerXp";

/**
 * Stats. A tab of the main app like the others (no page of its own); `watch` is the
 * small-screen layout the /tracker route still serves.
 */
export default function TrackerView({ watch = false }: { watch?: boolean }) {
  const {user}=useAuth();
  return user ? <StatsForUser key={user.id} uid={user.id} watch={watch}/> : null;
}

function StatsForUser({uid,watch}:{uid:string;watch:boolean}) {
  const { entries, loading, unavailable, refetch, addEntry } = useTrackerEntries();
  const { getMetrics } = useUserSettings();
  const metrics = getMetrics();
  const { awardEntryXp } = useTrackerXp();
  const [activeMetricId, setActiveMetricId] = useState<string | null>(null);
  const [floatingXP, setFloatingXP] = useState<{ id: number; value: number; x: number; y: number } | null>(null);
  const [milestone, setMilestone] = useState<{ id: string; title: string; icon: string; xp: number } | null>(null);

  const streak = getStreakDays(entries);
  const activeMetric = activeMetricId ? metrics.find((m) => m.id === activeMetricId) || null : null;

  const handleAdd = useCallback((metricId: string) => {
    setActiveMetricId(metricId);
  }, []);

  const handleSubmit = useCallback(async (metricId: string, value: number) => {
    const saved = await addEntry(metricId, value);
    setActiveMetricId(null);
    // No XP for an entry that never reached the database.
    if (!saved) return;
    const xp = await awardEntryXp(metricId, value);
    if (xp <= 0) return;
    setFloatingXP({ id: Date.now(), value: xp, x: window.innerWidth / 2, y: window.innerHeight / 2 });
    setTimeout(() => setFloatingXP(null), 1500);
  }, [addEntry, awardEntryXp]);

  // Group metrics by category
  const grouped = metrics.reduce<Record<string, typeof metrics>>((acc, m) => {
    if (!acc[m.categoryId]) acc[m.categoryId] = [];
    acc[m.categoryId].push(m);
    return acc;
  }, {});

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="text-muted-foreground animate-pulse">Loading...</div>
      </div>
    );
  }

  if (watch) {
    return (
      <>
        <TrackerWatchView entries={entries} streak={streak} onAdd={handleAdd} metrics={metrics} />
        <AnimatePresence>
          {activeMetric && (
            <TrackerInputModal
              metric={activeMetric}
              onSubmit={handleSubmit}
              onClose={() => setActiveMetricId(null)}
            />
          )}
        </AnimatePresence>
      </>
    );
  }

  return (
    <div>
      {unavailable && <button className="text-sm text-amber-400" onClick={()=>void refetch()}>Classic data may be incomplete · Retry</button>}
      <StatsJournal uid={uid} metrics={metrics} entries={entries}>
      <div>
        {/* Overview */}
        <TrackerOverviewBar entries={entries} streak={streak} />

        {/* Category Sections */}
        {Object.entries(grouped).map(([catId, metrics], catIndex) => {
          const cat = metrics[0];
          return (
            <motion.div
              key={catId}
              initial={false}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.1 + catIndex * 0.05 }}
              className="mb-8"
            >
              <div className="flex items-center gap-2 mb-4">
                <span className="text-xl">{cat.categoryIcon}</span>
                <h2 className="text-lg font-bold text-foreground/90">{cat.categoryName}</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {metrics.map((metric, i) => (
                  <TrackerStatCard
                    key={metric.id}
                    metric={metric}
                    todayValue={getTodayTotal(entries, metric.id)}
                    weekValue={getLast7DaysTotal(entries, metric.id)}
                    allTimeValue={getAllTimeTotal(entries, metric.id)}
                    index={catIndex * 3 + i}
                    onAdd={handleAdd}
                  />
                ))}
              </div>
            </motion.div>
          );
        })}

        {/* Calendar (click to expand) */}
        <TrackerCalendar entries={entries} />

        {/* Detailed Stats (click to expand) */}
        <TrackerDetailedStats entries={entries} />

        {/* 12-Month Activity Pulse */}
        <TrackerActivityPulse entries={entries} />

        {/* Computer time (Minute Tracker agent) */}
        <ComputerTime />

        {/* Achievements */}
        <TrackerAchievements entries={entries} onMilestone={setMilestone} />

        {/* Recent Log */}
        <TrackerRecentLog entries={entries} />
      </div>

      </StatsJournal>

      {/* Input Modal */}
      <AnimatePresence>
        {activeMetric && (
          <TrackerInputModal
            metric={activeMetric}
            onSubmit={handleSubmit}
            onClose={() => setActiveMetricId(null)}
          />
        )}
      </AnimatePresence>

      <TrackerMilestoneModal milestone={milestone} onClose={() => setMilestone(null)} />

      {/* Floating XP */}
      <AnimatePresence>
        {floatingXP && (
          <motion.div
            key={floatingXP.id}
            initial={{ opacity: 1, y: 0, scale: 1 }}
            animate={{ opacity: 0, y: -100, scale: 1.5 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.5 }}
            className="fixed pointer-events-none z-[100] text-3xl font-bold text-stat-value"
            style={{ left: floatingXP.x - 40, top: floatingXP.y - 20 }}
          >
            +{floatingXP.value} XP
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
