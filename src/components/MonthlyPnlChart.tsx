import { useMemo, useState } from "react";
import { formatMonthEs, formatUsd, formatUsdCompact } from "../lib/format";

export interface MonthlyPnlPoint {
  month: string; // YYYY-MM
  income: number;
  expense: number;
  net: number;
}

interface MonthlyPnlChartProps {
  data: MonthlyPnlPoint[];
  hideValues: boolean;
}

export function MonthlyPnlChart({ data, hideValues }: MonthlyPnlChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 920;
  const height = 260;
  const padLeft = 64;
  const padRight = 20;
  const padTop = 18;
  const padBottom = 34;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const { minVal, maxVal, ticks, yZero, netPath, slots } = useMemo(() => {
    if (data.length === 0) {
      return {
        minVal: -100,
        maxVal: 1000,
        ticks: [-100, 0, 500, 1000],
        yZero: padTop + innerH * 0.85,
        netPath: "",
        slots: [] as Array<{
          cx: number;
          incY: number;
          incH: number;
          expY: number;
          expH: number;
          netY: number;
        }>,
      };
    }

    const vals = data.flatMap((d) => [d.income, d.expense, d.net, 0]);
    const rawMin = Math.min(...vals);
    const rawMax = Math.max(...vals);
    const span = Math.max(200, rawMax - rawMin);
    const minV = rawMin < 0 ? rawMin - span * 0.1 : 0;
    const maxV = rawMax + span * 0.12;

    const yFor = (val: number) =>
      padTop + innerH - ((val - minV) / Math.max(1, maxV - minV)) * innerH;
    const zeroY = yFor(0);

    const slotW = innerW / data.length;
    const computedSlots = data.map((d, i) => {
      const cx = padLeft + slotW * (i + 0.5);
      const incTop = yFor(d.income);
      const expTop = yFor(d.expense);
      return {
        cx,
        incY: Math.min(incTop, zeroY),
        incH: Math.max(0, Math.abs(zeroY - incTop)),
        expY: Math.min(expTop, zeroY),
        expH: Math.max(0, Math.abs(zeroY - expTop)),
        netY: yFor(d.net),
      };
    });

    const netLine = computedSlots
      .map((s, i) => `${i === 0 ? "M" : "L"} ${s.cx.toFixed(1)} ${s.netY.toFixed(1)}`)
      .join(" ");

    const tks = Array.from({ length: 5 }, (_, i) => minV + ((maxV - minV) * i) / 4);

    return {
      minVal: minV,
      maxVal: maxV,
      ticks: tks,
      yZero: zeroY,
      netPath: netLine,
      slots: computedSlots,
    };
  }, [data, innerH, innerW]);

  const yForValue = (val: number) =>
    padTop + innerH - ((val - minVal) / Math.max(1, maxVal - minVal)) * innerH;

  const activePoint = hoverIdx !== null ? data[hoverIdx] : null;
  const activeSlot = hoverIdx !== null ? slots[hoverIdx] : null;
  const barWidth = data.length > 0 ? Math.min(20, Math.max(6, (innerW / data.length) * 0.28)) : 12;

  if (data.length === 0) {
    return (
      <div className="flex h-60 items-center justify-center rounded-xl border border-dashed border-[#232d45] text-sm text-slate-400">
        No hay movimientos en este periodo.
      </div>
    );
  }

  return (
    <div className="relative select-none">
      <div className="relative w-full overflow-hidden">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-64 w-full">
          {ticks.map((tick, i) => {
            const y = yForValue(tick);
            return (
              <g key={i}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  stroke="#1f2940"
                  strokeDasharray="3 3"
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 text-[11px]"
                >
                  {formatUsdCompact(tick, hideValues)}
                </text>
              </g>
            );
          })}

          <line
            x1={padLeft}
            x2={width - padRight}
            y1={yZero}
            y2={yZero}
            stroke="#334155"
            strokeWidth="1"
          />

          {slots.map((s, i) => (
            <g key={data[i].month}>
              {s.incH > 0 && (
                <rect
                  x={s.cx - barWidth - 1.5}
                  y={s.incY}
                  width={barWidth}
                  height={s.incH}
                  rx="3"
                  fill="#10b981"
                  opacity={hoverIdx === null || hoverIdx === i ? 0.92 : 0.45}
                />
              )}
              {s.expH > 0 && (
                <rect
                  x={s.cx + 1.5}
                  y={s.expY}
                  width={barWidth}
                  height={s.expH}
                  rx="3"
                  fill="#ef4444"
                  opacity={hoverIdx === null || hoverIdx === i ? 0.92 : 0.45}
                />
              )}
              <text
                x={s.cx}
                y={height - 8}
                textAnchor="middle"
                className="fill-slate-400 text-[11px]"
              >
                {formatMonthEs(data[i].month)}
              </text>
            </g>
          ))}

          {netPath && (
            <path d={netPath} fill="none" stroke="#8b5cf6" strokeWidth="2.4" strokeLinecap="round" />
          )}

          {slots.map((s, i) => (
            <g key={`dot-${data[i].month}`}>
              <circle
                cx={s.cx}
                cy={s.netY}
                r={hoverIdx === i ? 5 : 3}
                fill="#8b5cf6"
                stroke={hoverIdx === i ? "#ffffff" : "none"}
                strokeWidth="1.5"
              />
              <rect
                x={s.cx - innerW / data.length / 2}
                y={padTop}
                width={innerW / data.length}
                height={innerH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
                onMouseLeave={() => setHoverIdx(null)}
              />
            </g>
          ))}
        </svg>

        {activePoint && activeSlot && (
          <div
            className="pointer-events-none absolute top-3 z-10 min-w-[175px] rounded-xl border border-[#2c3857] bg-[#0f1524]/95 p-3 text-xs shadow-xl"
            style={{
              left: `${Math.min(72, Math.max(8, (activeSlot.cx / width) * 100))}%`,
            }}
          >
            <div className="mb-1.5 font-semibold text-slate-200">
              {formatMonthEs(activePoint.month)}
            </div>
            <div className="flex items-center justify-between gap-4 text-emerald-400">
              <span>• Ingresos:</span>
              <span className="font-semibold">{formatUsd(activePoint.income, hideValues)}</span>
            </div>
            <div className="flex items-center justify-between gap-4 text-red-400">
              <span>• Gastos:</span>
              <span className="font-semibold">{formatUsd(activePoint.expense, hideValues)}</span>
            </div>
            <div className="mt-1 flex items-center justify-between gap-4 border-t border-[#232d45] pt-1 text-violet-300">
              <span>• Neto:</span>
              <span className="font-semibold">{formatUsd(activePoint.net, hideValues, true)}</span>
            </div>
          </div>
        )}
      </div>

      <div className="mt-2 flex items-center justify-center gap-6 text-xs text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
          Gastos
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
          Ingresos
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-violet-500" />
          Neto
        </span>
      </div>
    </div>
  );
}
