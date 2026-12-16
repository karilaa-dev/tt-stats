import {
  aqua,
  Dots,
  Folder,
  ink,
  lime,
  milk,
  pink,
  Star,
  Waves,
} from "./wrapped-stickers"

export const wrappedTitle = "@ttgrab Wrapped"
type Stat = readonly [label: string, value: string]

export function MediaGlyph({ index }: { index: number }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="-13 -13 26 26"
      fill={ink}
      aria-hidden="true"
    >
      {index === 0 ? (
        <>
          <rect x="-12" y="-9" width="24" height="18" rx="4" />
          <path d="M-3-5L5 0L-3 5Z" fill={milk} />
        </>
      ) : index === 1 ? (
        <>
          <rect
            x="-11"
            y="-10"
            width="22"
            height="20"
            rx="3"
            fill="none"
            stroke={ink}
            strokeWidth="2.5"
          />
          <circle cx="4" cy="-4" r="2.3" />
          <path d="M-10 6L-4-2L2 5L5 2L10 7V9H-10Z" />
        </>
      ) : (
        <path
          d="M-9-4V4M-3-10V10M3-6V6M9-9V9"
          stroke={ink}
          strokeWidth="3.4"
          strokeLinecap="round"
        />
      )}
    </svg>
  )
}

function Shared({ stat, caption }: { stat: Stat; caption: string }) {
  const split = caption.lastIndexOf(" ", 21)
  const size = Math.min(46, 108 / stat[1].length)
  return (
    <g transform="translate(38 474)">
      <rect
        width="308"
        height="65"
        rx="13"
        fill={pink}
        stroke={ink}
        strokeWidth="3"
      />
      <text
        x="42"
        y={33 + size * 0.34}
        fontSize={size}
        textAnchor="middle"
        fontWeight="900"
      >
        {stat[1]}
      </text>
      <text x="84" y="28" fontSize="16.5" fontWeight="700" letterSpacing="-.4">
        {caption.slice(0, split)}
        <tspan x="84" y="48">
          {caption.slice(split + 1)}
        </tspan>
      </text>
      <Star x={284} y={35} size={13} />
    </g>
  )
}

// The SVG is also the full-resolution export. Keep all styling and art inside it.
export function WrappedPoster({
  year,
  total,
  mix,
  rows,
  shared,
}: {
  year: number
  total: Stat
  mix: Stat[]
  rows: Stat[]
  shared?: { stat: Stat; caption: string }
}) {
  const folder =
    "M16 213Q16 194 36 194H116Q126 194 141 207L155 219H348Q368 219 368 241V542Q368 562 348 562H36Q16 562 16 542Z"
  const rowHeight = (shared ? 136 : 213) / rows.length
  const size = Math.min(118, 233 / total[1].length)
  return (
    <svg
      className="wrapped-poster"
      viewBox="0 0 384 610"
      width="384"
      height="610"
      role="img"
      aria-label={[
        `${wrappedTitle} ${year}`,
        ...[total, ...mix, ...rows, ...(shared ? [shared.stat] : [])].map(
          (stat) => stat.join(" ")
        ),
      ].join(", ")}
      fontFamily="Arial, sans-serif"
      fill={ink}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect width="384" height="610" fill={aqua} />
      <Waves d="M159 147C231 67 279 180 325 111S428 121 448 162" />
      <Dots x={336} y={207} r={82} />
      <text x="21" y="43" fontSize="21" fontWeight="900" letterSpacing="-.9">
        {wrappedTitle}
      </text>
      <g transform="translate(320 35) rotate(6)">
        <rect x="-43" y="-15.5" width="86" height="31" fill={ink} rx="16" />
        <text
          textAnchor="middle"
          y="7"
          fill={lime}
          fontWeight="900"
          fontSize="20"
        >
          {year}
        </text>
      </g>
      <path
        d={folder}
        transform="translate(0 7)"
        stroke={ink}
        strokeWidth="4"
      />
      <path d={folder} fill={pink} stroke={ink} strokeWidth="4" />
      <path d="M32 209H95M104 209H110" stroke={milk} strokeWidth="4" />
      <rect
        x="24"
        y="223"
        width="336"
        height="330"
        rx="18"
        fill={milk}
        stroke={ink}
        strokeWidth="3.7"
      />
      <text
        x="23"
        y={108 + size * 0.34}
        fontWeight="900"
        fontSize={size}
        letterSpacing="-.8"
      >
        {total[1]}
      </text>
      <text
        x="28"
        y="179"
        fontWeight="900"
        fontSize={Math.min(24, 192 / total[0].length)}
        letterSpacing="-.7"
      >
        {total[0]}
      </text>
      <g transform="translate(278 142) rotate(10) scale(.52)">
        <Folder />
      </g>
      <Star x={191} y={84} size={13} />
      <Star x={181} y={111} size={6} />
      <Star x={345} y={73} size={9} fill={milk} />
      {mix.map(([label, value], i) => (
        <g key={label} transform={`translate(${38 + i * 106} 240)`}>
          <rect y="4" width="96" height="81" rx="13" />
          <rect
            width="96"
            height="81"
            rx="13"
            fill={lime}
            stroke={ink}
            strokeWidth="3"
          />
          <text
            x="48"
            y="43"
            textAnchor="middle"
            fontSize={Math.min(42, 136 / value.length)}
            fontWeight="900"
          >
            {value}
          </text>
          {label.length <= 7 && (
            <g transform="translate(14 54) scale(.78)">
              <MediaGlyph index={i} />
            </g>
          )}
          <text
            x={label.length <= 7 ? 59 : 48}
            y="67"
            textAnchor="middle"
            fontSize={Math.min(15, 131 / label.length)}
            fontWeight="700"
            letterSpacing="-.35"
          >
            {label}
          </text>
        </g>
      ))}
      {rows.map(([label, value], index) => (
        <g
          key={label}
          transform={`translate(42 ${332 + (index + 0.5) * rowHeight})`}
        >
          <text
            y="6"
            fontSize={Math.min(16.6, 270 / label.length)}
            fontWeight="600"
            letterSpacing="-.25"
          >
            {label}
          </text>
          <text
            x="300"
            y="6"
            textAnchor="end"
            fontWeight="900"
            fontSize={Math.min(17.4, 216 / value.length)}
            letterSpacing="-.46"
          >
            {value}
          </text>
          {index !== rows.length - 1 && (
            <path
              d={`M0 ${rowHeight / 2}h300`}
              stroke={ink}
              strokeWidth="1.5"
            />
          )}
        </g>
      ))}
      {shared && <Shared {...shared} />}
      <text
        x="192"
        y="593"
        fontSize="14.4"
        textAnchor="middle"
        fontWeight="800"
      >
        stats.ttgrab.app/wrapped
      </text>
    </svg>
  )
}

export async function saveWrappedCard(poster: SVGSVGElement, year: number) {
  const image = new Image()
  image.src =
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(new XMLSerializer().serializeToString(poster))
  await image.decode()
  const canvas = document.createElement("canvas")
  canvas.width = poster.width.baseVal.value * 3
  canvas.height = poster.height.baseVal.value * 3
  const context = canvas.getContext("2d")
  if (!context) throw new Error("Canvas unavailable")
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  const link = document.createElement("a")
  link.download = `@ttgrab-wrapped-${year}.png`
  link.href = canvas.toDataURL("image/png")
  link.click()
}
