import { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { PRESSURE_ACTIVE_MIN_MMHG, PRESSURE_LIMIT_MMHG } from '@/lib/types/telemetry';
import type { RollingPoint } from '@/stores/telemetryStore';

interface PressureChartProps {
  points: RollingPoint[];
  isCalibrated: boolean;
}

export function PressureChart({ points, isCalibrated }: PressureChartProps) {
  const slotRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const plotRef = useRef<uPlot | null>(null);

  useEffect(() => {
    const slot = slotRef.current;
    const el = containerRef.current;
    if (!slot || !el) return;

    const width = Math.max(240, Math.floor(slot.clientWidth));
    const height = Math.max(135, Math.floor(slot.clientHeight));
    const opts: uPlot.Options = {
      width,
      height,
      padding: [8, 8, 2, 2],
      cursor: { show: true },
      legend: { show: false },
      scales: {
        x: { time: false },
        y: {
          auto: false,
          range: [0, 220],
        },
      },
      axes: [
        {
          stroke: '#7A90A6',
          grid: { stroke: 'rgba(148, 177, 209, 0.28)', width: 1 },
          ticks: { stroke: 'rgba(148, 177, 209, 0.35)' },
          values: (_u, vals) => vals.map((v) => `${Math.round(v)}s`),
          font: '10px JetBrains Mono, monospace',
          size: 26,
          gap: 4,
        },
        {
          stroke: '#647A92',
          grid: { stroke: 'rgba(148, 177, 209, 0.28)', width: 1 },
          ticks: { stroke: 'rgba(148, 177, 209, 0.35)' },
          font: '10px JetBrains Mono, monospace',
          size: 34,
          gap: 4,
        },
      ],
      series: [
        {},
        {
          label: 'Tekanan',
          stroke: '#1F82EB',
          width: 2.2,
          fill: 'rgba(31, 130, 235, 0.12)',
        },
        {
          label: 'Batas 170',
          stroke: 'rgba(224, 32, 87, 0.7)',
          width: 1.2,
          dash: [5, 5],
        },
        {
          label: 'Zona Aktif 40',
          stroke: 'rgba(14, 159, 110, 0.45)',
          width: 1,
          dash: [3, 5],
        },
      ],
    };

    const initialData: uPlot.AlignedData = [
      [0, 60],
      [null, null],
      [PRESSURE_LIMIT_MMHG, PRESSURE_LIMIT_MMHG],
      [PRESSURE_ACTIVE_MIN_MMHG, PRESSURE_ACTIVE_MIN_MMHG],
    ];

    const plot = new uPlot(opts, initialData, el);
    plotRef.current = plot;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const nextW = Math.max(220, Math.floor(entry.contentRect.width));
        const nextH = Math.max(120, Math.floor(entry.contentRect.height));
        plot.setSize({ width: nextW, height: nextH });
      }
    });
    ro.observe(slot);

    return () => {
      ro.disconnect();
      plot.destroy();
      plotRef.current = null;
    };
  }, []);

  useEffect(() => {
    const plot = plotRef.current;
    if (!plot) return;

    if (points.length === 0) {
      plot.setData([
        [0, 60],
        [null, null],
        [PRESSURE_LIMIT_MMHG, PRESSURE_LIMIT_MMHG],
        [PRESSURE_ACTIVE_MIN_MMHG, PRESSURE_ACTIVE_MIN_MMHG],
      ]);
      return;
    }

    const latestT = points[points.length - 1].t;
    const windowStart = latestT - 60;
    const xs: number[] = [];
    const ys: number[] = [];
    const limitLine: number[] = [];
    const activeLine: number[] = [];

    let maxY = 220;
    for (const pt of points) {
      const rel = Math.max(0, pt.t - windowStart);
      xs.push(rel);
      ys.push(pt.p);
      limitLine.push(PRESSURE_LIMIT_MMHG);
      activeLine.push(PRESSURE_ACTIVE_MIN_MMHG);
      if (pt.p + 20 > maxY) maxY = Math.ceil(pt.p + 20);
    }

    plot.setScale('x', { min: 0, max: 60 });
    plot.setScale('y', { min: 0, max: maxY });
    plot.setData([xs, ys, limitLine, activeLine]);
  }, [points]);

  return (
    <section
      aria-label="Grafik tekanan 60 detik berjalan"
      className="glass-card flex h-full flex-col rounded-[18px] p-2.5"
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <h2 className="text-xs font-bold text-[#111E2E]">Kurva Tekanan (60 dtk)</h2>
          <span className="hidden text-[10.5px] text-[#6B8096] sm:inline">
            {isCalibrated ? 'mmHg' : 'Sensor mentah'} · zona aktif 40–169 · batas 170
          </span>
        </div>
        <span className="rounded-full bg-[#EAF3FD] px-2 py-0.5 font-mono-tabular text-[10.5px] font-semibold text-[#186EC8]">
          {points.length} sampel
        </span>
      </div>
      <div ref={slotRef} className="relative min-h-[135px] w-full flex-1 overflow-hidden">
        <div ref={containerRef} className="absolute inset-0" />
      </div>
    </section>
  );
}
