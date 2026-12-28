When a visual change involves a UI/UX decision, use Claude Design to show me multiple detailed mockups to choose from before implementing. For every visual change, including small ones, include screenshots of the result at each size checked, from Chromium only unless another browser looks different.

Check visual changes using Playwright. In Chromium and WebKit, use 320 x 568, 320 x 460, 568 x 320, 393 x 660 and 768 x 1024 with touch, and 1440 x 900 with a mouse. In Firefox, 320 x 568 and 1440 x 900 are enough. For changes that don't affect layout, Chromium and WebKit at 320 x 568 and 1440 x 900 are enough. If the change affects the layout of the board, the header or the opening screen, also check 3440 x 1440 and 1080 x 1920 with a mouse, in Chromium. If one can't run, say so.

No screen size should scroll sideways; some vertical scrolling is fine.
