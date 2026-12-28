'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { signOut, useSession } from 'next-auth/react'

interface CourseOption {
  id: string
  code: string
  title: string
}

interface FacultyHeaderProps {
  courses: CourseOption[]
  selectedCourseId: string
  onCourseChange?: (courseId: string) => void
  onRefresh?: () => void
  refreshing?: boolean
}

export default function FacultyHeader({
  courses,
  selectedCourseId,
  onCourseChange,
  onRefresh,
  refreshing = false,
}: FacultyHeaderProps) {
  const { data: session } = useSession()
  const [liveTime, setLiveTime] = useState<string>('')
  const displayedFacultyName = session?.user?.name || session?.user?.email || 'Faculty'

  useEffect(() => {
    const updateTime = () => {
      const now = new Date()
      setLiveTime(
        `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(
          2,
          '0'
        )}:${String(now.getSeconds()).padStart(2, '0')}`
      )
    }
    updateTime()
    const timer = setInterval(updateTime, 1000)
    return () => clearInterval(timer)
  }, [])

  return (
    <header className="sticky top-0 z-30 shadow-md">
      <div style={{ backgroundColor: '#8B3A62' }} className="px-4 sm:px-8 py-3.5 text-white">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-white/20 border border-white/30 text-white font-bold flex items-center justify-center text-base tracking-wider">
              A
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                  Faculty Analytics
                </h1>
                <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-white/20 text-white border border-white/30 font-mono">
                  Live DB
                </span>
              </div>
              <p className="text-xs text-white/85 mt-0.5">
                Course-scoped concept mastery, knowledge gaps, assessments, and intervention outcomes
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/dashboard"
              className="bg-white/15 hover:bg-white/25 border border-white/30 rounded-lg px-3 py-1.5 text-xs font-medium text-white transition-colors"
            >
              Student View
            </Link>

            {courses.length > 0 && (
              <div className="bg-white/15 border border-white/25 rounded-lg px-3 py-1 flex flex-col justify-center">
                <label htmlFor="faculty-course-select" className="text-xs text-white/80 font-medium">
                  Assigned Course
                </label>
                <select
                  id="faculty-course-select"
                  value={selectedCourseId}
                  onChange={(e) => onCourseChange?.(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-white border-none focus:outline-none cursor-pointer pr-2 [&>option]:text-slate-900"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                className="bg-white/15 hover:bg-white/25 disabled:opacity-50 border border-white/30 rounded-lg px-3 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
              >
                {refreshing ? 'Refreshing...' : 'Refresh'}
              </button>
            )}

            <div className="bg-white/15 border border-white/25 rounded-lg px-3 py-1 text-right hidden sm:block">
              <div className="text-xs text-white/80 font-medium">Faculty</div>
              <div className="text-xs font-semibold text-white">{displayedFacultyName}</div>
            </div>

            <button
              type="button"
              onClick={() => void signOut({ callbackUrl: '/login' })}
              className="bg-white/15 hover:bg-white/25 border border-white/30 rounded-lg px-3 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              Sign Out
            </button>

            <div className="flex items-center gap-2 bg-white/15 border border-white/25 rounded-lg px-3 py-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400" aria-hidden="true" />
              <span className="text-xs font-mono font-semibold tracking-wider text-white tabular-nums">
                {liveTime || '--:--:--'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </header>
  )
}
