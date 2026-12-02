const icon = (pixels: string): string => `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">${pixels}</svg>`;
export const DMW_MEMORIES = [
  { title: "迷雾破局", line: "看清自己的视线", icon: icon('<path fill="#fbbf24" d="M5 5h6v8H5zM6 2h4v2H6zM4 13h8v1H4z"/><path fill="#fff1b8" d="M7 7h2v4H7z"/><path fill="#53b9b3" d="M4 4h8v1H4z"/>') },
  { title: "野球霸王", line: "不走预设的捷径", icon: icon('<path fill="#fff1b8" d="M3 5h2V3h2v2h1V2h2v3h1V3h2v7l-3 4H5l-3-5H1V6h2z"/><path fill="#fbbf24" d="M4 11h7v2H4z"/><path fill="#ef4444" d="M4 14h7v1H4z"/>') },
  { title: "荒野种树", line: "勇敢冲破高墙", icon: icon('<path fill="#45d994" d="M6 1h4v2h3v3h2v4H1V6h2V3h3z"/><path fill="#d0ffab" d="M5 3h4v2H5zM3 6h3v2H3z"/><path fill="#bf8c4d" d="M7 9h2v5h3v1H4v-1h3z"/>') },
] as const;
