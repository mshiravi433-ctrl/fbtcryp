/* Project the selected device-only exercise. Never export trade rows or NPC ranks. */
const rows = (v) => (Array.isArray(v) ? v : []);
export function guidedLabEvidence(s, action) {
  const count = (key) => rows(s[key]).length;
  const result = {
    source: "device-only educational simulation",
    status: "virtual",
    xp: s.xp,
  };
  switch (action) {
    case "predict":
      return {
        ...result,
        count: count("predictions"),
        done: rows(s.predictions).filter((p) => p.settled).length,
      };
    case "paper":
      return {
        ...result,
        paperTrades: count("paperTrades"),
        done: rows(s.paperTrades).filter((p) => p.closed).length,
      };
    case "invest":
    case "compare":
      return { ...result, count: count("portfolios") };
    case "challenges":
      return { ...result, count: count("challenges") };
    case "strategy":
      return { ...result, count: count("strategies") };
    case "defi":
      return { ...result, count: count("defi") };
    case "whatif":
      return { ...result, count: count("whatifs") };
    case "leaderboard":
      return {
        ...result,
        description:
          "Only your local XP is reported. Practice NPCs are not real competitors or verified rankings.",
      };
    default:
      return {
        ...result,
        lessonsDone: rows(s.lessons?.completed).length,
        balance: s.balance,
      };
  }
}
