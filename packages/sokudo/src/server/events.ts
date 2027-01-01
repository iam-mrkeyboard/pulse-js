// ============================================================================
// FILE: src/server/events.ts
// Names of events that look like a mistake.
//
// Any element can get events of its own (new CustomEvent('saved')), so an unknown name is
// not wrong by itself. One that is almost the name of a browser's event is.
// ============================================================================

/** Every event of the browser that an element, the document or the window can get. */
const EVENTS = ('abort afterprint animationcancel animationend animationiteration animationstart auxclick beforeinput beforematch beforeprint beforetoggle beforeunload blur '
  + 'cancel canplay canplaythrough change click close command compositionend compositionstart compositionupdate contextlost contextmenu contextrestored copy cuechange cut '
  + 'dblclick devicemotion deviceorientation drag dragend dragenter dragleave dragover dragstart drop durationchange emptied encrypted ended enterpictureinpicture error '
  + 'focus focusin focusout formdata fullscreenchange fullscreenerror gotpointercapture hashchange input invalid keydown keypress keyup languagechange leavepictureinpicture '
  + 'load loadeddata loadedmetadata loadstart lostpointercapture message messageerror mousedown mouseenter mouseleave mousemove mouseout mouseover mouseup offline online '
  + 'pagehide pageshow paste pause play playing pointercancel pointerdown pointerenter pointerleave pointerlockchange pointermove pointerout pointerover pointerup popstate '
  + 'progress ratechange readystatechange reset resize scroll scrollend securitypolicyviolation seeked seeking select selectionchange selectstart slotchange stalled storage '
  + 'submit suspend timeupdate toggle touchcancel touchend touchmove touchstart transitioncancel transitionend transitionrun transitionstart unload visibilitychange '
  + 'volumechange waiting wheel').split(' ');
const KNOWN = new Set(EVENTS);
/** Names from other frameworks. */
const ELSEWHERE: Record<string, string> = { doubleclick: 'dblclick' };

/**
 * Whether `name` is `event`, or another name, with one letter missing, wrong or too many, or two that changed places.
 * A letter too many at the end can be a name of one's own, such as `closed`.
 */
export function isTypo(name: string, event: string): boolean {
  let start = 0, end = 0;
  while (start < name.length && name[start] === event[start]) start++;
  while (end < Math.min(name.length, event.length) - start && name[name.length - 1 - end] === event[event.length - 1 - end]) end++;
  const wrong = name.slice(start, name.length - end), right = event.slice(start, event.length - end);
  if (wrong.length === 2 && right.length === 2) return wrong[0] === right[1] && wrong[1] === right[0];
  // Short names are too close to other words.
  return event.length > 4 && wrong.length + right.length > 0 && wrong.length < 2 && right.length < 2 && !(right === '' && end === 0);
}

/** What to write instead of `attribute`, an event handler that would never run. Nothing if it can be right. */
export function meantEvent(attribute: string): string | undefined {
  // on:click and on:click|once, as in Svelte, and onClickCapture, as in React.
  const name = attribute.slice(2).toLowerCase(), bare = name.replace(/^:/, '').replace(/\|.*$/, '');
  if (KNOWN.has(name)) return;
  const base = bare.replace(/capture$/, '');
  const event = [ELSEWHERE[bare], ...[bare, base].filter((other) => other !== name && KNOWN.has(other)), EVENTS.find((other) => isTypo(name, other))].find(Boolean);
  return event && `on${event[0].toUpperCase()}${event.slice(1)}`;
}
