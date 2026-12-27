/**
 * Keep stateless agents attached to the host's current service bundle. The old
 * constructor injection captured boot-time null readers forever, even after
 * Intent OS setServices() or a per-turn bundle attached the actual module.
 * Each invocation gets its own instance: concurrent turn overrides cannot leak
 * into another request, and replacing a reader cannot change an in-flight call.
 * This binds dependencies only; it does not grant consent or execution rights.
 */
export function createServiceBoundAgent(factory, { keys = [], getServices = () => ({}), fixed = {} } = {}) {
  const instantiate = (overrides = null) => {
    const services = { ...getServices(), ...(overrides && typeof overrides === 'object' ? overrides : {}) };
    const selected = Object.fromEntries(keys.map(key => [key, services[key] ?? null]));
    return factory({ ...selected, ...fixed });
  };
  const base = instantiate();
  return Object.fromEntries(Object.entries(base).map(([name, value]) => [name, typeof value !== 'function' ? value : (...args) => {
    // handleIntent receives a trusted, per-request context. User message text
    // and extracted financial entities are never interpreted as a service map.
    const contextServices = name === 'handleIntent' ? args[1]?.services : null;
    const agent = instantiate(contextServices);
    return agent[name](...args);
  }]));
}
