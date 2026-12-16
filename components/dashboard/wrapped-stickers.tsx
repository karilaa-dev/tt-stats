import { useId } from "react"

// Inline SVG keeps the illustrations available when the poster is saved offline.
export const ink = "#191329"
export const milk = "#fffaeb"
export const pink = "#ff79bd"
export const lime = "#d5fe51"
export const purple = "#8167ff"
export const aqua = "#38ebe3"

export function Star({
  x,
  y,
  size,
  fill = ink,
}: {
  x: number
  y: number
  size: number
  fill?: string
}) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${size})`}
      fill={fill}
      stroke="none"
      d="M0-1C.12-.26.26-.12 1 0 .26.12.12.26 0 1-.12.26-.26.12-1 0-.26-.12-.12-.26 0-1Z"
    />
  )
}

export function Waves({ d, count = 6 }: { d: string; count?: number }) {
  return (
    <g fill="none" stroke={ink} strokeWidth="2.2">
      {Array.from({ length: count }, (_, i) => (
        <path key={i} transform={`translate(0 ${i * 8})`} d={d} />
      ))}
    </g>
  )
}

export function Dots({ x, y, r }: { x: number; y: number; r: number }) {
  const id = useId()
  return (
    <>
      <defs>
        <pattern
          id={id}
          width="7"
          height="7"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(24)"
        >
          <circle cx="2" cy="2" r="1.15" fill={ink} />
        </pattern>
      </defs>
      <circle cx={x} cy={y} r={r} fill={`url(#${id})`} />
    </>
  )
}

function Palm() {
  return (
    <g fill={ink} stroke="none">
      <path d="M-8 76Q3 42-2 0H2Q9 35 3 76Z" />
      {[-45, 3, 47, 88, 144, 194, 230].map((angle) => (
        <path
          key={angle}
          transform={`rotate(${angle})`}
          d="M0 0Q-31-16-52 12Q-40 6-30 7L-26 2L-27 7L-15 5L-10 1L-10 5L0 3Z"
        />
      ))}
      <circle r="7" />
    </g>
  )
}

function Sunset() {
  return (
    <>
      <path fill="#ff9666" d="M-90-60H90V60H-90Z" stroke="none" />
      <path fill="#ffb363" d="M-90-42H90V60H-90Z" stroke="none" />
      <circle cx="19" cy="-3" r="42" fill="#ffe75d" />
      <path fill={aqua} d="M-90 10H90V60H-90Z" />
      <path
        fill={purple}
        d="M-130 11Q-105-6-84 0Q-45-15-30 5L-5 10H38Q67-9 83 0Q101-11 130 0V17H-130Z"
      />
      <path fill="#6caeff" d="M-138 38Q-59 3 4 30T145 25V113H-138Z" />
      <path fill={purple} d="M-140 53Q-58 23-12 44T145 33V125H-140Z" />
      <path
        stroke={milk}
        strokeWidth="3.4"
        d="M6 21h28M13 26h15M-86 29h20M66 20h20M-34 35h22M30 55h34M-10 61h14M70 39h27"
      />
      <path fill={ink} d="M-141 55Q-95 24-54 45T15 84H-141Z" />
      <g transform="translate(-66 -26) rotate(11) scale(1.08)">
        <Palm />
      </g>
      <path d="M60-38q7-1 10 5q3-7 11-7M43-51q5 0 8 4q1-5 8-6" fill="none" />
      <Star x={44} y={-17} size={6} fill={milk} />
      <Star x={-5} y={40} size={6} fill={milk} />
    </>
  )
}

function Flower({ fill = milk }: { fill?: string }) {
  return (
    <g stroke={ink} strokeWidth="3">
      {Array.from({ length: 8 }, (_, i) => (
        <ellipse
          key={i}
          transform={`rotate(${45 * i})`}
          cy="-19"
          rx="10.7"
          ry="17"
          fill={fill}
        />
      ))}
      <circle r="16" fill="#ffe75d" />
      <path strokeWidth="3.5" d="M-5-5v5M5-5v5M-7 5Q0 12 7 5" fill="none" />
    </g>
  )
}

function Meadow() {
  return (
    <>
      <path fill="#6caeff" d="M-90-60H90V60H-90Z" />
      <circle cx="42" cy="-55" r="27" fill="#ffe75d" />
      <path fill={lime} d="M-132 2Q-11-48 130 15V120H-132Z" />
      <path fill="#45cf84" d="M-135 67Q-14-3 134 12V116H-135Z" />
      <path
        fill={milk}
        stroke={milk}
        strokeWidth="5"
        d="M-89-55H-57Q-52-71-38-63Q-27-82-14-60Q-2-60 2-51H-89Z"
      />
      <path strokeWidth="4" d="M31-21Q15 4 22 57" fill="none" />
      <path
        fill={lime}
        d="M22 35Q0 35-1 13Q19 16 22 35ZM22 43Q28 22 51 27Q49 41 22 43Z"
      />
      <g transform="translate(25 -21) rotate(12)">
        <Flower />
      </g>
      <g transform="translate(-39 5) rotate(-13) scale(.67)">
        <Flower fill={pink} />
      </g>
      <g transform="translate(-76 49) scale(.83)">
        <Flower />
      </g>
      <g transform="translate(65 46) rotate(13) scale(.64)">
        <Flower fill={pink} />
      </g>
      <Star x={-19} y={-47} size={9} fill={milk} />
    </>
  )
}

export function Photo({ video = false }: { video?: boolean }) {
  const clip = useId()
  return (
    <g stroke={ink} strokeWidth="4">
      <rect x="-93" y="-59" width="190" height="129" rx="17" fill={ink} />
      <rect x="-95" y="-64" width="190" height="128" rx="17" fill={milk} />
      <defs>
        <clipPath id={clip}>
          <rect x="-87" y="-56" width="174" height="112" rx="11" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`} strokeWidth="2.7">
        {video ? <Sunset /> : <Meadow />}
      </g>
      <rect
        x="-87"
        y="-56"
        width="174"
        height="112"
        rx="11"
        fill="none"
        strokeWidth="2.3"
      />
      {video && (
        <g transform="scale(.84)">
          <circle cy="4" r="36" fill={ink} stroke={milk} strokeWidth="10" />
          <circle cy="4" r="36" fill={ink} />
          <circle r="36" fill={milk} />
          <path
            d="M-10-18Q-10-22-6-20L19-3Q23 0 19 3L-6 20Q-10 22-10 18Z"
            fill={ink}
          />
        </g>
      )}
    </g>
  )
}

const down = "M-7-23H7V0L17-9L25 0L0 23L-25 0L-17-9L-7 0Z"
export function SaveBadge() {
  return (
    <g stroke={ink} strokeWidth="4">
      <circle cy="4" r="41" fill={ink} stroke={milk} strokeWidth="10" />
      <circle cy="4" r="41" fill={ink} />
      <circle r="41" fill={lime} />
      <path d="M-30-12Q-22-30-3-32" fill="none" stroke={milk} />
      <path transform="translate(0 -3) scale(.94)" d={down} fill={ink} />
      <path d="M-16 24H16" />
    </g>
  )
}

export function NoteBadge() {
  return (
    <g stroke={ink} strokeWidth="3.6">
      <circle cx="1" cy="4" r="33" fill={ink} stroke={milk} strokeWidth="9" />
      <circle cx="1" cy="4" r="33" fill={ink} />
      <circle r="33" fill={purple} />
      <path
        d="M-7 4V-16L17-21V7C17 17-1 21 0 9Q1 3 10 3V-9L0-7V12C0 21-18 25-18 14Q-17 7-7 7Z"
        fill={aqua}
        strokeWidth="2.6"
      />
    </g>
  )
}

export function Heart() {
  const d = "M0 30C-40 5-38-15-23-23Q-9-30 0-16Q13-33 26-20C42-4 22 17 0 30Z"
  return (
    <g stroke={ink} strokeWidth="4">
      <path d={d} fill={ink} stroke={milk} strokeWidth="13" />
      <path d={d} transform="translate(2 4)" fill={ink} />
      <path d={d} fill="#ff484c" />
      <path d="M-22-8Q-21-16-13-16" fill="none" stroke={milk} />
    </g>
  )
}

export function Folder({ total }: { total?: string }) {
  const back =
    "M-128-60Q-128-75-113-75H-61Q-51-75-44-67L-31-54H111Q128-54 128-38V87Q128 102 112 102H-112Q-128 102-128 87Z"
  const cover =
    "M-128-24Q-128-36-113-36H-38Q-26-36-19-26L-12-18H112Q128-18 128-2L118 94Q117 108 101 108H-103Q-117 108-118 94Z"
  const size = total ? Math.min(104, 222 / total.length) : 0
  return (
    <g stroke={ink} strokeWidth="5">
      <path d={back} transform="translate(0 9)" fill={ink} />
      <path d={back} fill="#e84d9b" />
      <g className="wrapped-photos">
        <g transform="translate(-40 -58) rotate(-18) scale(.78)">
          <Photo />
        </g>
        <g transform="translate(38 -69) rotate(14) scale(.88)">
          <Photo video />
        </g>
      </g>
      <path d={cover} fill={ink} strokeWidth="7" />
      <path d={cover} transform="translate(0 -5)" fill={pink} />
      <path
        d="M-116-17Q-116-30-104-30H-69M-59-30H-53M26-12H88"
        stroke={milk}
        strokeWidth="4"
        fill="none"
      />
      {total ? (
        <g transform="translate(-4 40) rotate(1)" strokeWidth="3.6">
          <rect x="-77" y="-46" width="156" height="99" rx="14" fill={ink} />
          <rect x="-79" y="-50" width="156" height="99" rx="14" fill={milk} />
          <text
            x="-3"
            y={size * 0.34}
            fontFamily="Arial, sans-serif"
            fontSize={size}
            fontWeight="900"
            fill={ink}
            textAnchor="middle"
            stroke="none"
          >
            {total}
          </text>
          <path d="M49-40H65V-25" fill="none" stroke={pink} />
        </g>
      ) : (
        <>
          <path
            transform="translate(-4 43) scale(1.45)"
            d={down}
            fill={ink}
            strokeWidth="3"
          />
          <path d="M-33 85H25" strokeWidth="6" />
        </>
      )}
      <Star x={-98} y={21} size={12} fill={milk} />
      <Star x={94} y={65} size={17} fill={milk} />
      <Star x={100} y={43} size={6} />
    </g>
  )
}

export function SavedCover({ total }: { total?: string }) {
  return (
    <svg
      aria-hidden="true"
      className="wrapped-art wrapped-cover"
      viewBox="0 55 384 345"
      width="384"
      height="345"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Waves d="M-43 180C33 74 84 229 169 151S291 70 413 179" />
      <Waves d="M-32 307C27 305 37 392 128 353S256 264 429 330" />
      <Dots x={73} y={159} r={57} />
      <Dots x={275} y={308} r={90} />
      <Star x={45} y={236} size={21} />
      <Star x={72} y={99} size={12} fill={milk} />
      <Star x={343} y={207} size={22} fill={milk} />
      <Star x={334} y={233} size={9} />
      <g transform="translate(192 251) rotate(-7) scale(1.02)">
        <Folder total={total} />
      </g>
      <g className="wrapped-badges">
        <g transform="translate(310 312) rotate(11) scale(1.12)">
          <SaveBadge />
        </g>
        <g transform="translate(62 151) rotate(-14)">
          <NoteBadge />
        </g>
      </g>
      <path
        d="M225 84L216 71M238 85L240 68M246 90L259 82"
        fill="none"
        stroke={ink}
        strokeWidth="3.2"
      />
      <Star x={119} y={81} size={16} />
      <Star x={42} y={362} size={9} fill={milk} />
      <Star x={175} y={115} size={10} fill={milk} />
    </svg>
  )
}
