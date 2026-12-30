// Swipes over a part of the page, which are the same as pressing its arrows: to the left for what's next.
// Only for fingers and pens, since a mouse has the arrows, and selects text.
// The part needs `touch-action: pan-y pinch-zoom`, or else the browser takes the swipes for scrolling. That's what
// they're for while the page is zoomed in, though, or else they couldn't get to what's beside the part that shows.

// `onSwipe` is given 1 for next, or -1 for previous, before the finger lets go.
function listenForSwipes(element, onSwipe) {
  const START_PIXELS = 8; // Up to here, it may still be a tap.
  const SWIPE_PIXELS = 24;
  const HOLD_MS = 500; // Staying put for this long is for selecting text.
  let swipe = null; // { id, x, y, time, isSideways }, from where and when it began
  let wasSwiped = false; // Letting go can count as a click on what's under the finger.

  const isZoomed = () => visualViewport.scale > 1.01; // It isn't always exactly 1 again after zooming out.
  const followZoom = () => { element.style.touchAction = isZoomed() ? 'manipulation' : ''; };
  visualViewport.addEventListener('resize', followZoom);
  followZoom(); // It can still be zoomed in after a refresh.

  element.addEventListener('pointerdown', (e) => {
    wasSwiped = false;
    if (!e.isPrimary || e.pointerType === 'mouse' || e.button || isZoomed()) return;
    swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, isSideways: false };
  });
  element.addEventListener('pointermove', (e) => {
    if (swipe?.id !== e.pointerId) return;
    const [x, y] = [e.clientX - swipe.x, e.clientY - swipe.y];
    if (!swipe.isSideways) {
      if (Math.hypot(x, y) < START_PIXELS) return;
      // Which way it goes is decided once, at the start.
      swipe.isSideways = Math.abs(x) > Math.abs(y) && e.timeStamp - swipe.time < HOLD_MS;
      if (!swipe.isSideways) swipe = null;
    }
    if (!swipe || Math.abs(x) < SWIPE_PIXELS) return;
    swipe = null; // The rest of it does nothing.
    wasSwiped = true;
    onSwipe(-Math.sign(x));
  });
  for (const type of ['pointerup', 'pointercancel']) element.addEventListener(type, () => { swipe = null; });
  // A second finger, anywhere on the page, is for zooming.
  document.addEventListener('pointerdown', (e) => { if (!e.isPrimary) swipe = null; });
  // The keyboard's clicks have no `detail`, and always count.
  element.addEventListener('click', (e) => { if (wasSwiped && e.detail) e.stopPropagation(); }, true);
}
