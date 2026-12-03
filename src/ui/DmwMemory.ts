const icon = (pixels: string): string => `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">${pixels}</svg>`;
export const DMW_MEMORIES = [
  { title: "迷雾破局", line: "看清自己的视线", icon: icon('<path fill="#fbbf24" d="M5 5h6v8H5zM6 2h4v2H6zM4 13h8v1H4z"/><path fill="#fff1b8" d="M7 7h2v4H7z"/><path fill="#53b9b3" d="M4 4h8v1H4z"/>') },
  { title: "荒野护树", line: "在荒野守住愿望", icon: icon('<path fill="#45d994" d="M6 1h4v2h3v3h2v4H1V6h2V3h3z"/><path fill="#d0ffab" d="M5 3h4v2H5zM3 6h3v2H3z"/><path fill="#bf8c4d" d="M7 9h2v5h3v1H4v-1h3z"/>') },
  { title: "破壁拓荒", line: "勇敢冲破高墙", icon: icon('<path fill="#b49ce9" d="M1 3h7v4H1zM10 3h5v4h-5zM1 9h5v4H1zM8 9h7v4H8z"/><path fill="#fff1b8" d="M9 1h2v3H9zM7 5h3v2H7zM5 8h3v2H5zM6 10h2v4H6z"/>') },
] as const;
