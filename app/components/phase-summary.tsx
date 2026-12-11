export default function PhaseSummary({ hours, actual, expected }: {
  hours: number;
  actual: number;
  expected: string;
}) {
  return (
    <div className="phase-summary">
      <div className="phase-invested" aria-live="polite" aria-atomic="true">
        <b className="phase-invested-value">{Number(hours.toFixed(2))} <span className="phase-invested-unit">小时</span></b>
        <small>本阶段已投入</small>
      </div>
      <div className="phase-contribution-summary">
        <b>{actual}% <span className="phase-expected-summary">/ {expected}</span></b>
        <small>实际贡献 / 期望贡献</small>
      </div>
    </div>
  );
}
