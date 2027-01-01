/** Enter submits only a committed message; Shift+Enter inserts a newline.
 * Safari/IME can report isComposing=false for the final composing Enter. */
export function shouldSubmitAssistantMessage(event) {
  const native=event.nativeEvent || event;
  return event.key==='Enter' && !event.shiftKey && !event.isComposing && !native.isComposing
    && event.keyCode!==229 && native.keyCode!==229 && !event.defaultPrevented;
}
