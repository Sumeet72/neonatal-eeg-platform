import React from "react";

const PATHS = {
  home: "M3 11 12 4l9 7M5 10v10h5v-6h4v6h5V10", baby: "M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM12 5c0-2 2-2 2-3M9 12h.01M15 12h.01M9 16c2 1.6 4 1.6 6 0",
  file: "M6 3h8l4 4v14H6zM14 3v5h4M9 13h6M9 17h6", chat: "M4 5h16v11H9l-5 4z", calendar: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5",
  pill: "M10 20a5 5 0 0 1-7-7l9-9a5 5 0 0 1 7 7zM8 8l7 7", alert: "M12 3 2 20h20zM12 10v4M12 17h.01", clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 2",
  bell: "M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4", user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c0-5 4-7 8-7s8 2 8 7", users: "M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21c0-5 3-7 7-7s7 2 7 7M16 4a4 4 0 0 1 0 8M19 14c2 1 3 3 3 7",
  logout: "M14 4h5v16h-5M4 12h11M11 8l4 4-4 4", menu: "M4 6h16M4 12h16M4 18h16", left: "M15 5l-7 7 7 7", right: "M9 5l7 7-7 7", expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", shrink: "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16 16l5 5", eye: "M2 12c3-5 6-7 10-7s7 2 10 7c-3 5-6 7-10 7S5 17 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z", eyeoff: "M3 3l18 18M6 7c-2 1-3 3-4 5 3 5 6 7 10 7 2 0 3 0 5-1M10 5h2c4 0 7 2 10 7l-2 3",
  pulse: "M2 12h5l2-7 4 14 3-9 1 2h5", upload: "M12 16V4M7 9l5-5 5 5M4 20h16", shield: "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z", book: "M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1zM12 6v14",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v6M12 7h.01", chart: "M4 20V4M4 20h16M8 16v-4M13 16V8M18 16v-6", mail: "M3 6h18v13H3zM3 7l9 7 9-7", x: "M5 5l14 14M19 5 5 19", check: "M4 12l5 6L20 6", plus: "M12 5v14M5 12h14",
};
export default function Icon({ name, size = 20 }) {
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={PATHS[name]} /></svg>;
}
