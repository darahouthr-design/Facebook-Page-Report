import { useMemo, useState } from 'react';
import { formatDisplayDate, formatNumber, formatShortDate } from '../lib/dateUtils';

export interface DailyChartPoint {
  date: string;
  chatCount: number;
  commentCount: number;
}

interface DailyTrendChartProps {
  data: DailyChartPoint[];
}

export function DailyTrendChart({ data }: DailyTrendChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const maxValue = useMemo(() => {
    const highest = data.reduce(
      (acc, point) => Math.max(acc, point.chatCount, point.commentCount),
      0,
    );
    if (highest <= 10) return 10;
    const magnitude = Math.pow(10, Math.floor(Math.log10(highest)));
    return Math.ceil(highest / magnitude) * magnitude;
  }, [data]);

  const yTicks = useMemo(() => {
    return [0, Math.round(maxValue * 0.25), Math.round(maxValue * 0.5), Math.round(maxValue * 0.75), maxValue];
  }, [maxValue]);

  const activePoint = hoveredIndex !== null ? data[hoveredIndex] : data[data.length - 1];

  const chartWidth = 860;
  const chartHeight = 250;
  const padLeft = 44;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 32;
  const plotWidth = chartWidth - padLeft - padRight;
  const plotHeight = chartHeight - padTop - padBottom;

  const groupWidth = data.length > 0 ? plotWidth / data.length : plotWidth;
  const barWidth = Math.max(4, Math.min(18, groupWidth * 0.3));
  const barGap = Math.max(2, Math.min(5, groupWidth * 0.08));

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            និន្នាការប្រចាំថ្ងៃ (Chat និង Comment)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            ប្រៀបធៀបចំនួនអ្នកចូល Chat និង Comment តាមថ្ងៃនីមួយៗ
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block" aria-hidden="true" />
            <span>អ្នកចូល Chat</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-xs bg-teal-600 inline-block" aria-hidden="true" />
            <span>ចំនួន Comment</span>
          </div>
        </div>
      </div>

      {activePoint && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 pb-4 mb-2 border-b border-slate-100">
          <span className="font-mono tabular-nums font-medium text-slate-900">
            {formatDisplayDate(activePoint.date)}
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            Chat:{' '}
            <strong className="font-mono tabular-nums text-blue-700">
              {formatNumber(activePoint.chatCount)}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            Comment:{' '}
            <strong className="font-mono tabular-nums text-teal-700">
              {formatNumber(activePoint.commentCount)}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            សរុប:{' '}
            <strong className="font-mono tabular-nums text-slate-900">
              {formatNumber(activePoint.chatCount + activePoint.commentCount)}
            </strong>
          </span>
        </div>
      )}

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="w-full min-w-[540px] h-60 select-none"
          role="img"
          aria-label="ក្រាហ្វិកប្រចាំថ្ងៃបង្ហាញចំនួន Chat និង Comment"
          onMouseLeave={() => setHoveredIndex(null)}
        >
          {/* Horizontal grid lines */}
          {yTicks.map((tick) => {
            const y = padTop + plotHeight - (tick / maxValue) * plotHeight;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={chartWidth - padRight}
                  y2={y}
                  stroke="#F1F5F9"
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-400 font-mono text-[10px] tabular-nums"
                >
                  {formatNumber(tick)}
                </text>
              </g>
            );
          })}

          {/* Grouped bars */}
          {data.map((point, index) => {
            const centerX = padLeft + index * groupWidth + groupWidth / 2;
            const chatHeight = (point.chatCount / maxValue) * plotHeight;
            const commentHeight = (point.commentCount / maxValue) * plotHeight;
            const chatY = padTop + plotHeight - chatHeight;
            const commentY = padTop + plotHeight - commentHeight;
            const isHovered = hoveredIndex === index;

            const showLabel =
              data.length <= 14 ||
              index === 0 ||
              index === data.length - 1 ||
              index % Math.ceil(data.length / 8) === 0;

            return (
              <g
                key={point.date}
                onMouseEnter={() => setHoveredIndex(index)}
                className="cursor-pointer"
              >
                <rect
                  x={padLeft + index * groupWidth}
                  y={padTop}
                  width={groupWidth}
                  height={plotHeight}
                  fill={isHovered ? '#F8FAFC' : 'transparent'}
                />

                {/* Chat Bar */}
                <rect
                  x={centerX - barWidth - barGap / 2}
                  y={chatY}
                  width={barWidth}
                  height={Math.max(chatHeight, point.chatCount > 0 ? 2 : 0)}
                  rx={2}
                  fill={isHovered ? '#1D4ED8' : '#2563EB'}
                />

                {/* Comment Bar */}
                <rect
                  x={centerX + barGap / 2}
                  y={commentY}
                  width={barWidth}
                  height={Math.max(commentHeight, point.commentCount > 0 ? 2 : 0)}
                  rx={2}
                  fill={isHovered ? '#0F766E' : '#0D9488'}
                />

                {showLabel && (
                  <text
                    x={centerX}
                    y={chartHeight - 8}
                    textAnchor="middle"
                    className={`font-mono text-[10px] tabular-nums ${
                      isHovered ? 'fill-slate-900 font-semibold' : 'fill-slate-400'
                    }`}
                  >
                    {formatShortDate(point.date)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
