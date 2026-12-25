/** Single URL contract shared by the Lab landing and its learning shortcuts. */
export const LAB_CHILDREN = {
  practice: ['predict', 'paper', 'invest', 'guide'],
  learn: ['challenges', 'lessons', 'risk', 'glossary'],
  advanced: ['strategy', 'defi', 'whatif']
};
export const LAB_TOOLS = ['compare', 'level', 'leaderboard'];
export function resolveLabView(params) {
  const child = params.get('child');
  const childTab = Object.keys(LAB_CHILDREN).find((tab) =>
    LAB_CHILDREN[tab].includes(child)
  );
  const requested = params.get('tab');
  const tab =
    childTab ||
    (Object.hasOwn(LAB_CHILDREN, requested) ? requested : 'practice');
  const tool = LAB_TOOLS.includes(params.get('tool'))
    ? params.get('tool')
    : null;
  return { tab, child: tool ? null : childTab ? child : null, tool };
}
export function labViewParams(tab, child = null, tool = null) {
  const params = new URLSearchParams({ tab });
  if (tool && LAB_TOOLS.includes(tool)) params.set('tool', tool);
  else if (LAB_CHILDREN[tab]?.includes(child)) params.set('child', child);
  return params;
}
