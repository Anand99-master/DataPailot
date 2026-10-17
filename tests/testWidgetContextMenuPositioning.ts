import { describe, it } from 'node:test';

export interface MenuCoords {
  top: number;
  left: number;
  openUpward: boolean;
  maxHeight: number;
}

export interface ButtonRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

export function computeMenuCoordinates(
  buttonRect: ButtonRect,
  viewport: { width: number; height: number },
  menuMeasured?: { width: number; scrollHeight: number }
): MenuCoords | null {
  // If button has scrolled completely out of view, return null
  if (buttonRect.bottom < 0 || buttonRect.top > viewport.height) {
    return null;
  }

  const VIEWPORT_MARGIN = 10;
  const GAP = 5;

  const menuWidth = menuMeasured ? menuMeasured.width : 224;
  const naturalHeight = menuMeasured ? (menuMeasured.scrollHeight + 2) : 385;

  const spaceBelow = viewport.height - buttonRect.bottom;
  const spaceAbove = buttonRect.top;

  const neededSpaceBelow = naturalHeight + VIEWPORT_MARGIN + GAP;

  let openUpward = false;
  if (spaceBelow >= neededSpaceBelow) {
    // Sufficient space below: open downward
    openUpward = false;
  } else if (spaceAbove >= naturalHeight + VIEWPORT_MARGIN + GAP) {
    // Insufficient space below, but sufficient space above: open upward
    openUpward = true;
  } else {
    // In very constrained viewports where neither side fits completely, open on whichever side has more space
    openUpward = spaceAbove > spaceBelow;
  }

  const maxViewportHeight = Math.max(160, viewport.height - (2 * VIEWPORT_MARGIN));
  const maxHeight = Math.min(naturalHeight, maxViewportHeight);

  let top: number;
  if (openUpward) {
    // Position above the button: bottom of menu touches GAP above buttonRect.top
    top = buttonRect.top - GAP - naturalHeight;
    // Do not allow the top of the menu to be clipped by the top of the viewport
    if (top < VIEWPORT_MARGIN) {
      top = VIEWPORT_MARGIN;
    }
    // Keep menu within the viewport bottom
    if (top + maxHeight > viewport.height - VIEWPORT_MARGIN) {
      top = Math.max(VIEWPORT_MARGIN, viewport.height - VIEWPORT_MARGIN - maxHeight);
    }
  } else {
    // Position below the button: top of menu touches GAP below buttonRect.bottom
    top = buttonRect.bottom + GAP;
    // If bottom of menu would overflow viewport bottom, shift upward or clamp
    if (top + maxHeight > viewport.height - VIEWPORT_MARGIN) {
      top = Math.max(VIEWPORT_MARGIN, viewport.height - VIEWPORT_MARGIN - maxHeight);
    }
  }

  // Anchor horizontally to button's right edge
  let left = buttonRect.right - menuWidth;
  // Keep safe margin from right viewport edge
  if (left + menuWidth > viewport.width - VIEWPORT_MARGIN) {
    left = viewport.width - menuWidth - VIEWPORT_MARGIN;
  }
  // Keep safe margin from left viewport edge
  if (left < VIEWPORT_MARGIN) {
    left = VIEWPORT_MARGIN;
  }

  return {
    top: Math.round(top),
    left: Math.round(left),
    openUpward,
    maxHeight: Math.round(maxHeight)
  };
}

export function runWidgetContextMenuTests(): { name: string; passed: boolean; error?: string }[] {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  function assert(name: string, condition: boolean, message?: string) {
    if (condition) {
      results.push({ name, passed: true });
    } else {
      results.push({ name, passed: false, error: message || 'Assertion failed' });
    }
  }

  const standardViewport = { width: 1440, height: 900 };

  // 1. Top-row widget: button at y=100. Should open downward with full height
  {
    const topRowBtn: ButtonRect = {
      top: 100,
      bottom: 124,
      left: 650,
      right: 674,
      width: 24,
      height: 24
    };
    const coords = computeMenuCoordinates(topRowBtn, standardViewport);
    assert('Top-row widget: coords calculated', coords !== null);
    if (coords) {
      assert('Top-row widget: opens downward', coords.openUpward === false);
      assert('Top-row widget: top positioned below button', coords.top === 129);
      assert('Top-row widget: Delete Widget fully visible in viewport', coords.top + coords.maxHeight <= standardViewport.height - 10);
      assert('Top-row widget: safe margin above', coords.top >= 10);
    }
  }

  // 2. Bottom-row widget: button at y=780 on 900px viewport. Space below = 96px (< 400px needed). Must open UPWARD!
  {
    const bottomRowBtn: ButtonRect = {
      top: 780,
      bottom: 804,
      left: 650,
      right: 674,
      width: 24,
      height: 24
    };
    const coords = computeMenuCoordinates(bottomRowBtn, standardViewport);
    assert('Bottom-row widget: coords calculated', coords !== null);
    if (coords) {
      assert('Bottom-row widget: opens upward when space below is insufficient', coords.openUpward === true);
      // Bottom of menu is at coords.top + coords.maxHeight. Should be above button top
      assert('Bottom-row widget: bottom of menu is anchored right above button', coords.top + coords.maxHeight <= bottomRowBtn.top);
      assert('Bottom-row widget: top has safe margin from viewport top', coords.top >= 10);
      assert('Bottom-row widget: Delete Widget at bottom is completely visible inside viewport', coords.top + coords.maxHeight <= standardViewport.height - 10);
    }
  }

  // 3. Middle-row widget: button at y=450 on 800px viewport. Space below = 326px (< 400px needed). Must open UPWARD!
  {
    const midRowBtn: ButtonRect = {
      top: 450,
      bottom: 474,
      left: 800,
      right: 824,
      width: 24,
      height: 24
    };
    const coords = computeMenuCoordinates(midRowBtn, { width: 1280, height: 800 });
    assert('Middle-row widget: coords calculated', coords !== null);
    if (coords) {
      assert('Middle-row widget: opens upward when space below is insufficient', coords.openUpward === true);
      assert('Middle-row widget: Delete Widget remains completely in view', coords.top + coords.maxHeight <= 800 - 10);
      assert('Middle-row widget: top of menu >= VIEWPORT_MARGIN', coords.top >= 10);
    }
  }

  // 4. Widget near right edge of the viewport
  {
    const rightEdgeBtn: ButtonRect = {
      top: 200,
      bottom: 224,
      left: 1420,
      right: 1438, // 2px from right viewport edge
      width: 24,
      height: 24
    };
    const coords = computeMenuCoordinates(rightEdgeBtn, standardViewport);
    assert('Right-edge widget: coords calculated', coords !== null);
    if (coords) {
      assert('Right-edge widget: right edge clamped inside viewport with margin', coords.left + 224 <= standardViewport.width - 10);
      assert('Right-edge widget: left edge >= margin', coords.left >= 10);
    }
  }

  // 5. Widget near left edge of the viewport
  {
    const leftEdgeBtn: ButtonRect = {
      top: 200,
      bottom: 224,
      left: 20,
      right: 44, // 44px from left viewport edge
      width: 24,
      height: 24
    };
    const coords = computeMenuCoordinates(leftEdgeBtn, standardViewport);
    assert('Left-edge widget: coords calculated', coords !== null);
    if (coords) {
      assert('Left-edge widget: left edge clamped inside viewport with margin', coords.left >= 10);
      assert('Left-edge widget: right edge <= viewport', coords.left + 224 <= standardViewport.width - 10);
    }
  }

  // 6. Constrained short viewport (e.g. 500px screen height)
  {
    const shortViewport = { width: 1024, height: 500 };
    const btn: ButtonRect = {
      top: 300,
      bottom: 324,
      left: 500,
      right: 524,
      width: 24,
      height: 24
    };
    const coords = computeMenuCoordinates(btn, shortViewport);
    assert('Short viewport: coords calculated', coords !== null);
    if (coords) {
      assert('Short viewport: opens upward', coords.openUpward === true);
      assert('Short viewport: top >= 10', coords.top >= 10);
      assert('Short viewport: bottom within viewport margin', coords.top + coords.maxHeight <= 500 - 10);
    }
  }

  // 7. Scrolled out of view: button scrolled above viewport
  {
    const scrolledOffBtn: ButtonRect = {
      top: -100,
      bottom: -76,
      left: 500,
      right: 524,
      width: 24,
      height: 24
    };
    const coords = computeMenuCoordinates(scrolledOffBtn, standardViewport);
    assert('Scrolled off-screen top: returns null to close menu', coords === null);
  }

  // 8. Scrolled out of view: button scrolled below viewport
  {
    const scrolledBelowBtn: ButtonRect = {
      top: 950,
      bottom: 974,
      left: 500,
      right: 524,
      width: 24,
      height: 24
    };
    const coords = computeMenuCoordinates(scrolledBelowBtn, standardViewport);
    assert('Scrolled off-screen bottom: returns null to close menu', coords === null);
  }

  return results;
}

// Direct execution
if (import.meta.url.endsWith(process.argv[1]) || process.argv[1]?.includes('testWidgetContextMenuPositioning')) {
  const results = runWidgetContextMenuTests();
  let passedCount = 0;
  for (const r of results) {
    if (r.passed) {
      passedCount++;
      console.log(`  ✓ ${r.name}`);
    } else {
      console.error(`  ✗ ${r.name}: ${r.error}`);
    }
  }
  console.log(`\n${passedCount}/${results.length} tests passed.`);
  if (passedCount !== results.length) {
    process.exit(1);
  }
}
