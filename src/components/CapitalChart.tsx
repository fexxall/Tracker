import { useMemo, useState } from "react";
import { formatDateShortEs, formatUsd, formatUsdCompact } from "../lib/format";

export interface CapitalPoint {
  date: string;
  income: number;
  expense: number;
  capital: number;
}

interface CapitalChartProps {
  data: CapitalPoint[];
  hideValues: boolean;
}

export function CapitalChart({ data, hideValues }: CapitalChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 920;
  const height = 270;
  const padLeft = 64;
  const padRight = 20;
  const padTop = 18;
  const padBottom = 34;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const { minVal, maxVal, ticks, areaPath, capitalLine, incomeLine, expenseLine, coords } =
    useMemo(() => {
      if (data.length === 0) {
        return {
          minVal: 0,
          maxVal: 1000,
          ticks: [0, 500, 1000],
          areaPath: "",
          capitalLine: "",
          incomeLine: "",
          expenseLine: "",
          coords: [] as Array<{ x: number; yCap: number; yInc: number; yExp: number }>,
        };
      }

      const values = data.flatMap((d) => [d.capital, d.income, d.expense, 0]);
      const rawMin = Math.min(...values);
      const rawMax = Math.max(...values);
      const span = Math.max(100, rawMax - rawMin);
      const minV = rawMin < 0 ? rawMin - span * 0.08 : 0;
      const maxV = rawMax + span * 0.1;

      const xFor = (i: number) =>
        data.length === 1 ? padLeft + innerW / 2 : padLeft + (i / (data.length - 1)) * innerW;
      const yFor = (val: number) =>
        padTop + innerH - ((val - minV) / Math.max(1, maxV - minV)) * innerH;

      const pts = data.map((d, i) => ({
        x: xFor(i),
        yCap: yFor(d.capital),
        yInc: yFor(d.income),
        yExp: yFor(d.expense),
      }));

      const lineFrom = (key: "yCap" | "yInc" | "yExp") =>
        pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p[key].toFixed(1)}`).join(" ");

      const baseY = yFor(0);
      const capLine = lineFrom("yCap");
      const area =
        pts.length > 0
          ? `${capLine} L ${pts[pts.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${pts[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`
          : "";

      const stepCount = 4;
      const tks = Array.from({ length: stepCount + 1 }, (_, i) => {
        return minV + ((maxV - minV) * i) / stepCount;
      });

      return {
        minVal: minV,
        maxVal: maxV,
        ticks: tks,
        areaPath: area,
        capitalLine: capLine,
        incomeLine: lineFrom("yInc"),
        expenseLine: lineFrom("yExp"),
        coords: pts,
      };
    }, [data, innerH, innerW]);

  const yForValue = (val: number) =>
    padTop + innerH - ((val - minVal) / Math.max(1, maxVal - minVal)) * innerH;

  const activeIdx = hoverIdx !== null && data[hoverIdx] ? hoverIdx : null;
  const activePoint = activeIdx !== null ? data[activeIdx] : null;
  const activeCoord = activeIdx !== null ? coords[activeIdx] : null;

  const labelStep = Math.max(1, Math.ceil(data.length / 6));

  if (data.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-[#232d45] text-sm text-slate-400">
        Añade tu primera cuenta o movimiento para visualizar la evolución del capital.
      </div>
    );
  }

  return (
    <div className="relative select-none">
      <div className="mb-3 flex flex-wrap items-center gap-5 text-xs text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-violet-500" />
          Capital
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
          Ganancias
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
          Gastos
        </span>
      </div>

      <div className="relative w-full overflow-hidden">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-64 w-full">
          <defs>
            <linearGradient id="capitalAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.48" />
              <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.03" />
            </linearGradient>
          </defs>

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

          {areaPath && <path d={areaPath} fill="url(#capitalAreaGrad)" />}
          {capitalLine && (
            <path d={capitalLine} fill="none" stroke="#8b5cf6" strokeWidth="2.4" strokeLinecap="round" />
          )}
          {incomeLine && (
            <path d={incomeLine} fill="none" stroke="#10b981" strokeWidth="1.6" strokeLinecap="round" />
          )}
          {expenseLine && (
            <path d={expenseLine} fill="none" stroke="#ef4444" strokeWidth="1.5" strokeLinecap="round" />
          )}

          {data.map((d, i) => {
            if (i % labelStep !== 0 && i !== data.length - 1) return null;
            const x = coords[i]?.x ?? padLeft;
            return (
              <text
                key={d.date}
                x={x}
                y={height - 8}
                textAnchor="middle"
                className="fill-slate-500 text-[11px]"
              >
                {formatDateShortEs(d.date)}
              </text>
            );
          })}

          {activeCoord && (
            <g>
              <line
                x1={activeCoord.x}
                x2={activeCoord.x}
                y1={padTop}
                y2={padTop + innerH}
                stroke="#64748b"
                strokeDasharray="3 3"
              />
              <circle cx={activeCoord.x} cy={activeCoord.yCap} r="4.5" fill="#8b5cf6" stroke="#fff" strokeWidth="1.5" />
              <circle cx={activeCoord.x} cy={activeCoord.yInc} r="3.5" fill="#10b981" />
              <circle cx={activeCoord.x} cy={activeCoord.yExp} r="3.5" fill="#ef4444" />
            </g>
          )}

          {coords.map((pt, i) => {
            const sliceW = data.length <= 1 ? innerW : innerW / (data.length - 1);
            return (
              <rect
                key={data[i].date}
                x={Math.max(padLeft, pt.x - sliceW / 2)}
                y={padTop}
                width={Math.max(8, sliceW)}
                height={innerH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
                onMouseLeave={() => setHoverIdx(null)}
              />
            );
          })}
        </svg>

        {activePoint && activeCoord && (
          <div
            className="pointer-events-none absolute top-3 z-10 min-w-[175px] rounded-xl border border-[#2c3857] bg-[#0f1524]/95 p-3 text-xs shadow-xl"
            style={{
              left: `${Math.min(72, Math.max(8, (activeCoord.x / width) * 100))}%`,
            }}
          >
            <div className="mb-1.5 font-semibold text-slate-200">
              {formatDateShortEs(activePoint.date)}
            </div>
            <div className="flex items-center justify-between gap-4 text-violet-300">
              <span>• Capital:</span>
              <span className="font-semibold">{formatUsd(activePoint.capital, hideValues)}</span>
            </div>
            <div className="flex items-center justify-between gap-4 text-emerald-400">
              <span>• Ganancias:</span>
              <span className="font-semibold">{formatUsd(activePoint.income, hideValues)}</span>
            </div>
            <div className="flex items-center justify-between gap-4 text-red-400">
              <span>• Gastos:</span>
              <span className="font-semibold">{formatUsd(activePoint.expense, hideValues)}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
