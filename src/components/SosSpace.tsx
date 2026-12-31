/**
 * An invisible copy of the SOS pill (.sos-space), for the end of a top row that the pill floats over
 * (App.tsx). Being the same word in the same font, it is as wide as the pill at every text size, so
 * what shares the row makes way rather than running under the pill.
 */
export default function SosSpace({ className = '' }: { className?: string }) {
  return <span className={`sos-space${className ? ` ${className}` : ''}`} aria-hidden="true">SOS</span>;
}
