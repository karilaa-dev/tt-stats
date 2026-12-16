import {
  aqua,
  Dots,
  Heart,
  ink,
  lime,
  milk,
  NoteBadge,
  Photo,
  pink,
  purple,
  SaveBadge,
  Star,
  Waves,
} from "./wrapped-stickers"
export type Artwork =
  | "inline"
  | "mix"
  | "day"
  | "streak"
  | "creator"
  | "shared"
  | "popular"
  | "ahead"
  | "first"
interface ArtProps {
  kind: Artwork
  day?: number
}

function Plane() {
  const d = "M-74-8L74-56L34 65L-8 29L-35 48L-36 10Z"
  return (
    <g stroke={ink} strokeWidth="4.5">
      <path d={d} stroke={milk} strokeWidth="14" fill={ink} />
      <path d={d} transform="translate(0 5)" fill={ink} />
      <path d={d} fill={milk} />
      <path d="M-36 10L74-56L-14 22L-35 48Z" fill={aqua} />
      <path d="M-35 48L-14 22L-8 29Z" fill={purple} strokeWidth="3" />
      <path d="M-14 22L74-56L34 65Z" fill={milk} />
      <path d="M12 36L54-28L33 53Z" fill="#b0f8f2" stroke="none" />
      <path d="M-50-7L-29-14M-22-16L-18-17" stroke={pink} strokeWidth="3" />
    </g>
  )
}

function Sticker({ kind, day }: ArtProps) {
  switch (kind) {
    case "inline":
      return (
        <>
          <g transform="translate(140 143) rotate(-9)">
            <path
              d="M-75-68H75Q97-68 97-46V46Q97 65 76 65H-60L-90 83L-83 63Q-97 60-97 47V-45Q-97-68-75-68Z"
              fill={milk}
              strokeWidth="5"
            />
            <g transform="translate(0 -8) scale(.83)">
              <Photo video />
            </g>
            <path d="M-69 54H60" strokeWidth="4" />
            <path d="M-69 54H-12" stroke={pink} strokeWidth="4" />
            <circle cx="-12" cy="54" r="5" fill={pink} strokeWidth="2" />
          </g>
          <g className="wrapped-badges">
            <g transform="translate(249 74) rotate(-9) scale(.93)">
              <Plane />
            </g>
            <g transform="translate(253 178) rotate(9) scale(.85)">
              <Heart />
            </g>
          </g>
        </>
      )
    case "mix":
      return (
        <>
          <g transform="translate(129 117) rotate(-18)">
            <Photo />
          </g>
          <g transform="translate(223 120) rotate(12)">
            <Photo video />
          </g>
          <g className="wrapped-badges">
            <g transform="translate(126 185) rotate(-10) scale(1.08)">
              <NoteBadge />
            </g>
            <g transform="translate(275 62) rotate(16) scale(.82)">
              <Heart />
            </g>
          </g>
        </>
      )
    case "day":
      return (
        <g transform="rotate(10 179 120)">
          <rect x="74" y="52" width="205" height="162" rx="22" fill={purple} />
          <rect x="82" y="42" width="205" height="162" rx="22" fill={milk} />
          <path d="M82 91V64q0-22 22-22h161q22 0 22 22v27Z" fill={pink} />
          {[122, 184, 246].map((x) => (
            <rect
              key={x}
              x={x - 8}
              y="21"
              width="16"
              height="46"
              rx="8"
              fill={lime}
            />
          ))}
          <text
            x="184"
            y="180"
            fontFamily="Arial, sans-serif"
            fontSize="100"
            textAnchor="middle"
            fontWeight="900"
            stroke="none"
            fill={ink}
          >
            {day}
          </text>
          <g transform="translate(262 177) rotate(-19)">
            <Heart />
          </g>
          <path d="M96 101H244M259 101h10" strokeWidth="3" stroke={purple} />
        </g>
      )
    case "streak":
      return (
        <>
          <path
            d="M81 38L117 57M71 70L103 77M108 13L133 40M233 169L257 182M219 184L232 207"
            fill="none"
            strokeWidth="5"
          />
          {[ink, pink, aqua, lime].map((fill, i) => (
            <path
              key={fill}
              fill={fill}
              transform={`translate(${i * 13 - 19} ${13 - i * 5})`}
              d="M184 17h72l-58 76h75L118 223l30-92H81Z"
            />
          ))}
        </>
      )
    case "shared":
      return (
        <g transform="rotate(-10 180 120)">
          <circle cx="124" cy="120" r="83" fill={pink} />
          <circle cx="236" cy="120" r="83" fill={aqua} />
          <path d="M180 59a83 83 0 0 1 0 122 83 83 0 0 1 0-122" fill={lime} />
          <g transform="translate(180 187) scale(.86)">
            <SaveBadge />
          </g>
          {[101, 259].map((x) => (
            <path
              key={x}
              transform={`translate(${x} 116)`}
              d="M-14-15v13m28-13v13m-39 15q25 36 50 0"
              fill="none"
              strokeWidth="9"
            />
          ))}
        </g>
      )
    case "ahead":
      return (
        <g transform="rotate(-9 180 120)">
          {[milk, purple, pink].map((fill, i) => (
            <rect
              key={fill}
              x={69 + i * 74}
              y={163 - 36 * i}
              width="66"
              height={42 + 36 * i}
              rx="14"
              fill={fill}
            />
          ))}
          <path fill={lime} d="M61 111l89-57-20-22 92-6-24 84-21-26-92 62Z" />
        </g>
      )
    case "popular":
      return (
        <>
          <g transform="translate(180 119) rotate(-7) scale(1.19)">
            <Photo video />
          </g>
          <g className="wrapped-badges">
            <g transform="translate(274 52) rotate(11) scale(1.14)">
              <Heart />
            </g>
            <g transform="translate(79 191) rotate(-12) scale(.75)">
              <Heart />
            </g>
          </g>
        </>
      )
    case "first":
      return (
        <g transform="rotate(9 180 120)">
          <ellipse cx="166" cy="205" rx="82" ry="15" fill={ink} />
          <path d="M104 206V26H118V206Z" fill={milk} />
          <path
            d="M118 43C175 -6 210 77 285 25L265 82 289 132C222 182 189 102 118 149Z"
            fill={lime}
          />
          <path d="M182 57V115L231 87Z" fill={pink} strokeWidth="8" />
          <circle cx="111" cy="25" r="13" fill={aqua} />
        </g>
      )
    case "creator":
      return (
        <g transform="rotate(-10 180 119)">
          <path
            d="m126 116-40 92 43-12 22 33 33-91 39 91 14-33 44 10-48-100"
            fill={aqua}
          />
          <path
            fill={lime}
            d="m180 10 25 16 30-1 9 28 23 17-9 28 5 29-26 13-14 26-29-5-27 12-22-21-29-6-3-30-17-24 15-25 1-29 28-9 20-22Z"
          />
          <g transform="translate(250 158) rotate(18) scale(.8)">
            <Heart />
          </g>
          <circle cx="181" cy="90" r="57" fill={milk} />
          <path d="m157 76 27-19h10v63m-32 0h48" fill="none" strokeWidth="15" />
        </g>
      )
  }
}

export function WrappedArt(props: ArtProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 360 240"
      width="360"
      height="240"
      className="wrapped-art"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Dots x={269} y={166} r={64} />
      <Dots x={87} y={81} r={52} />
      <Waves d="M-10 124C49 16 100 227 181 116S310 40 370 89" />
      <Star x={39} y={44} size={19} />
      <Star x={315} y={201} size={23} />
      <Star x={64} y={22} size={9} fill={milk} />
      <Star x={38} y={196} size={12} />
      <g stroke={ink} strokeWidth="5" fill="none">
        <Sticker {...props} />
      </g>
    </svg>
  )
}
