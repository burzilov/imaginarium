import React, { useId } from "react";
import { ELEPHANT_COLORS } from "../types";
import "../styles/elephant.css";

interface Props {
  color: string;
  size?: number;
  className?: string;
  title?: string;
  dancing?: boolean;
}

export const ElephantToken: React.FC<Props> = ({ color, size = 32, className, title, dancing = false }) => {
  const opt = ELEPHANT_COLORS.find((c) => c.id === color) ?? ELEPHANT_COLORS[1];
  const filterId = "elephant-outline-" + useId().replace(/:/g, "");
  const small = size <= 48 && !dancing;
  return (
    <svg
      overflow="visible"
      width={size}
      height={size}
      viewBox={dancing ? "-40 -32 190 190" : "-9 -10 150 150"}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={["elephant-token", className].filter(Boolean).join(" ")}
      style={{ "--elephant-color": opt.hex } as React.CSSProperties}
      aria-label={title ?? opt.label}
    >
      {title ? <title>{title}</title> : null}
      <g className={dancing ? "elephant-dancer" : undefined}>
        <defs>
          <filter id={filterId} x="-80" y="-100" width="300" height="320" colorInterpolationFilters="sRGB" filterUnits="userSpaceOnUse">
            <feMorphology in="SourceAlpha" operator="dilate" radius="3" result="darkA" />
            <feMorphology in="SourceAlpha" operator="dilate" radius="5.7" result="creamA" />
            <feOffset in="creamA" dx="0" dy="2.5" result="underA" />
            <feFlood floodColor="#171426" floodOpacity=".65" result="underC" />
            <feComposite in="underC" in2="underA" operator="in" result="under" />
            <feFlood floodColor="#fff0ca" result="creamC" />
            <feComposite in="creamC" in2="creamA" operator="in" result="cream" />
            <feFlood floodColor="#282238" result="darkC" />
            <feComposite in="darkC" in2="darkA" operator="in" result="dark" />
            <feMerge>
              <feMergeNode in="under" />
              <feMergeNode in="cream" />
              <feMergeNode in="dark" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <g transform="translate(5 0) scale(.92)">
          <g filter={"url(#"+filterId+")"}>
            <g className="elephant-part elephant-part--wing-back" data-pivot="73 62">
              <path d="M65 67 C61 45 65 24 78 9 C82 4 87 7 86 13 L84 25 C91 18 96 21 93 29 L88 40 C95 36 98 41 94 48 C90 59 83 69 73 75Z" style={{"fill": "#e8d3aa", "stroke": "#282238", "strokeWidth": "3", "strokeLinejoin": "round", "strokeLinecap": "round"}} />
            </g>
            <g className="elephant-part elephant-part--tail" data-pivot="21 73">
              <path d="M23 73 C14 72 11 77 10 84" style={{"fill": "none", "stroke": "var(--elephant-color)", "strokeWidth": "5.5", "strokeLinejoin": "round", "strokeLinecap": "round"}} />
              <path d="M5 81 Q11 78 15 84 L11 94 Q6 93 4 87Z" style={{"fill": "color-mix(in srgb, var(--elephant-color) 76%, #282241)", "stroke": "none"}} />
            </g>
            <g className="elephant-part elephant-part--leg-back-far" data-pivot="40 101">
              <g transform="translate(0 13)">
                <path d="M35 80 H48 L47 109 Q47 113 43 113 H34 Q31 113 32 108Z" style={{"fill": "color-mix(in srgb, var(--elephant-color) 55%, #282241)", "stroke": "none"}} />
              </g>
            </g>
            <g className="elephant-part elephant-part--leg-front-far" data-pivot="79 101">
              <g transform="translate(0 13)">
                <path d="M74 79 H87 L95 107 Q96 113 90 113 H80 Q77 113 76 108Z" style={{"fill": "color-mix(in srgb, var(--elephant-color) 55%, #282241)", "stroke": "none"}} />
              </g>
            </g>
            <g className="elephant-part elephant-part--leg-back" data-pivot="25 101">
              <g transform="translate(0 13)">
                <path d="M17 76 H37 L33 113 Q33 118 28 118 H14 Q10 118 11 112Z" style={{"fill": "var(--elephant-color)", "stroke": "none"}} />
                <path d="M17 113 h3.5 M24 113 h3" style={{"fill": "none", "stroke": "#fff5dc", "strokeWidth": "3.2", "strokeLinejoin": "round", "strokeLinecap": "round"}} />
              </g>
            </g>
            <g className="elephant-part elephant-part--leg-front" data-pivot="60 101">
              <g transform="translate(0 13)">
                <path d="M51 78 H70 L68 113 Q68 118 63 118 H48 Q44 118 46 112Z" style={{"fill": "var(--elephant-color)", "stroke": "none"}} />
                <path d="M51 113 h3.5 M58 113 h3" style={{"fill": "none", "stroke": "#fff5dc", "strokeWidth": "3.2", "strokeLinejoin": "round", "strokeLinecap": "round"}} />
              </g>
            </g>
            <g className="elephant-part elephant-part--body" data-pivot="47 85">
              <g transform="translate(0 13)">
                <path d="M15 63 C15 46 29 38 47 39 C64 37 79 42 86 53 L90 83 C88 97 76 102 61 99 H31 C17 99 12 83 15 63Z" style={{"fill": "var(--elephant-color)", "stroke": "none"}} />
                <path d="M14 85 C25 93 43 93 58 92 C73 92 83 88 89 82 L89 89 C85 99 73 102 61 99 H31 C21 99 15 94 14 85Z" style={{"fill": "color-mix(in srgb, var(--elephant-color) 76%, #282241)", "stroke": "none"}} />
              </g>
            </g>
            <g className="elephant-part elephant-part--trunk" data-pivot="108 56">
              <g transform="translate(0 13)">
                <path d="M99 29 C111 29 117 38 117 49 C117 62 111 75 115 80 C117 82 119 77 119 71 C120 64 128 64 128 72 C129 91 122 102 109 100 C96 98 94 85 97 71 L101 48Z" style={{"fill": "var(--elephant-color)", "stroke": "none"}} />
              </g>
            </g>
            <g className="elephant-part elephant-part--head" data-pivot="92 59">
              <g transform="translate(0 13)">
                <path d="M69 43 C68 27 79 17 94 18 C106 19 114 28 115 40 C116 51 114 64 109 72 C103 81 91 84 81 79 C71 74 67 60 69 43Z" style={{"fill": "var(--elephant-color)", "stroke": "none"}} />
                  <ellipse cx="103.5" cy="42" rx={small ? 9 : 6} ry={small ? 10 : 7} fill="#282238" />
                  <circle className="elephant-eye-highlight" cx={small ? 105.5 : 104.5} cy={small ? 39 : 39.5} r={small ? 4.5 : 2.6} fill="#ffffff" />
                <path d="M97 63 C104 68 111 64 116 57 C117 71 106 79 94 72Z" style={{"fill": "#fff2d2", "stroke": "#282238", "strokeWidth": "2.3", "strokeLinejoin": "round", "strokeLinecap": "round"}} />
              </g>
            </g>
            <g className="elephant-part elephant-part--wing" data-pivot="62 88">
              <path d="M68 87 C70 65 57 40 35 19 C28 12 20 7 15 10 C10 13 13 21 17 27 C8 25 6 31 11 38 L20 49 C10 46 8 53 14 60 L25 69 C17 70 18 77 25 81 C34 86 40 86 43 89 C51 98 64 98 68 87Z" style={{"fill": "#fff5dc", "stroke": "#282238", "strokeWidth": "3.4", "strokeLinejoin": "round", "strokeLinecap": "round"}} />
              <path d="M64 88 C63 69 50 47 29 26 C42 48 48 65 49 77 C42 78 37 77 32 75 C42 87 55 94 64 88Z" style={{"fill": "color-mix(in srgb, var(--elephant-color) 66%, #ffffff)", "stroke": "none"}} />
              <path d="M20 49 L36 58 M25 69 L40 74" style={{"fill": "none", "stroke": "#282238", "strokeWidth": "2.2", "strokeLinejoin": "round", "strokeLinecap": "round"}} />
            </g>
            <g className="elephant-part elephant-part--ear" data-pivot="82 55">
              <path d="M85 39 C70 35 59 43 58 57 C57 73 65 84 75 84 C86 84 94 73 94 60 C95 49 92 41 85 39Z" style={{"fill": "var(--elephant-color)", "stroke": "#282238", "strokeWidth": "3.4", "strokeLinejoin": "round", "strokeLinecap": "round"}} />
              <path d="M82 47 C71 44 66 50 66 59 C66 69 70 75 76 75 C83 75 87 66 87 58 C87 52 86 48 82 47Z" style={{"fill": "color-mix(in srgb, var(--elephant-color) 76%, #282241)", "stroke": "none"}} />
            </g>
            {dancing && (
              <g className="elephant-part elephant-part--crown">
                <path d="M86 34 L83 16 L93 22 L101 10 L108 21 L117 15 L116 34 Q101 31 86 34Z" fill="#ffd75e" stroke="#282238" strokeWidth="2.6" strokeLinejoin="round" />
                <path d="M87 29 Q101 26.5 115.5 29" stroke="#fff3bd" strokeWidth="2.4" strokeLinecap="round" />
                <circle cx="101" cy="23" r="2.5" fill="#e85d5d" />
              </g>
            )}
          </g>
        </g>
      </g>
    </svg>
  );
};
