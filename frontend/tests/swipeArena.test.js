import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

// Set up JSDOM environment before loading React / Motion / i18n
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/',
});

globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Element = dom.window.Element;
globalThis.Node = dom.window.Node;
globalThis.KeyboardEvent = dom.window.KeyboardEvent;
globalThis.MouseEvent = dom.window.MouseEvent;
globalThis.Event = dom.window.Event;
globalThis.localStorage = dom.window.localStorage;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

if (!globalThis.window.matchMedia) {
  globalThis.window.matchMedia = () => ({
    matches: false,
    media: '',
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
}

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const sampleLocations = [
  {
    id: 'loc-1',
    name: 'Warung Bakso Solo',
    rating: 4.8,
    distance: 'WALK',
    distanceKm: 0.7,
    category: 'Heavy Meal',
    budget: 'LOW',
    imageUrl: 'https://example.com/bakso.jpg',
  },
  {
    id: 'loc-2',
    name: 'Kopi Kenangan Senja',
    rating: 4.6,
    distance: 'RIDE',
    distanceKm: 2.4,
    category: 'Caffeine',
    budget: 'MED',
    imageUrl: 'https://example.com/kopi.jpg',
  },
  {
    id: 'loc-3',
    name: 'Sate Klathak Pak Bari',
    rating: 4.9,
    distance: 'GLOBAL',
    distanceKm: 8.5,
    category: 'Heavy Meal',
    budget: 'HIGH',
    imageUrl: 'https://example.com/sate.jpg',
  },
];

let viteServer;
let i18n;
let SwipeArena;
let originalGlobalFetch;

test.before(async () => {
  originalGlobalFetch = globalThis.fetch;
  globalThis.fetch = (url) => {
    if (String(url).includes('/api/auth/session')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ token: 'header.payload.signature', user_id: 'test-user' }),
      });
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
  };

  viteServer = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  i18n = (await viteServer.ssrLoadModule('/src/config/i18n.js')).default;
  SwipeArena = (await viteServer.ssrLoadModule('/src/components/SwipeArena.jsx')).default;

  await i18n.changeLanguage('en');
});

test.after(async () => {
  globalThis.fetch = originalGlobalFetch;
  if (viteServer) {
    await viteServer.close();
  }
});

async function mountArena(props = {}) {
  const container = document.createElement('div');
  document.body.innerHTML = '';
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(
      React.createElement(SwipeArena, {
        locations: sampleLocations,
        roomId: null,
        onComplete: () => {},
        ...props,
      })
    );
  });

  return {
    container,
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

test('renders clickable Reject and Savor buttons with localized labels and accessible card image', async () => {
  const { container, unmount } = await mountArena();

  const rejectBtn = container.querySelector('button.swipe-action-btn--reject');
  const savorBtn = container.querySelector('button.swipe-action-btn--savor');

  assert.ok(rejectBtn, 'Reject button should render');
  assert.ok(savorBtn, 'Savor button should render');
  assert.equal(rejectBtn.getAttribute('type'), 'button');
  assert.equal(savorBtn.getAttribute('type'), 'button');
  assert.equal(rejectBtn.getAttribute('aria-label'), 'Reject Warung Bakso Solo');
  assert.equal(savorBtn.getAttribute('aria-label'), 'Savor Warung Bakso Solo');

  // SwipeCard exposes accessible restaurant image with alt text
  const topCardImg = container.querySelector('img[alt="Warung Bakso Solo"]');
  assert.ok(topCardImg, 'Top SwipeCard should expose restaurant img with alt text');

  // Polite live region announces current card name, rating, and distance
  const liveRegion = container.querySelector('[role="status"][aria-live="polite"]');
  assert.ok(liveRegion, 'Polite aria-live status region should exist');
  assert.match(liveRegion.textContent, /Warung Bakso Solo/);
  assert.match(liveRegion.textContent, /4\.8/);
  assert.match(liveRegion.textContent, /0\.7 km/);

  await unmount();
});

test('clicking Reject and Savor buttons advances cards, updates live region, and calls onComplete', async () => {
  let completedWith = null;
  const { container, unmount } = await mountArena({
    onComplete: (accepted) => {
      completedWith = accepted;
    },
  });

  const liveRegion = container.querySelector('[role="status"][aria-live="polite"]');

  // Card 1: Reject via button click
  await act(async () => {
    container.querySelector('button.swipe-action-btn--reject').click();
  });

  assert.match(liveRegion.textContent, /Rejected Warung Bakso Solo/);
  assert.match(liveRegion.textContent, /Kopi Kenangan Senja/);
  assert.match(liveRegion.textContent, /4\.6/);
  assert.match(liveRegion.textContent, /2\.4 km/);

  // Card 2: Savor via button click
  await act(async () => {
    container.querySelector('button.swipe-action-btn--savor').click();
  });

  assert.match(liveRegion.textContent, /Savored Kopi Kenangan Senja/);
  assert.match(liveRegion.textContent, /Sate Klathak Pak Bari/);
  assert.match(liveRegion.textContent, /4\.9/);

  // Card 3: Reject via button click -> finishes deck
  await act(async () => {
    container.querySelector('button.swipe-action-btn--reject').click();
  });

  assert.equal(container.querySelector('button.swipe-action-btn--reject'), null);
  assert.equal(container.querySelector('button.swipe-action-btn--savor'), null);
  assert.match(liveRegion.textContent, /Rejected Sate Klathak Pak Bari/);
  assert.match(liveRegion.textContent, /All options reviewed/);

  // Wait for 300ms auto-transition timer
  await new Promise((resolve) => setTimeout(resolve, 350));
  assert.ok(Array.isArray(completedWith), 'onComplete should be called with accepted array');
  assert.equal(completedWith.length, 1);
  assert.equal(completedWith[0].id, 'loc-2');

  await unmount();
});

test('ArrowLeft and ArrowRight keyboard shortcuts advance once per card and ignore editable focus', async () => {
  let completedWith = null;
  const { container, unmount } = await mountArena({
    onComplete: (accepted) => {
      completedWith = accepted;
    },
  });

  const liveRegion = container.querySelector('[role="status"][aria-live="polite"]');

  // Add an input element and focus it — ArrowRight must be ignored
  const input = document.createElement('input');
  document.body.appendChild(input);
  input.focus();

  await act(async () => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  });
  assert.match(liveRegion.textContent, /Card 1 of 3: Warung Bakso Solo/);
  input.remove();

  // Repeat keydown should also be ignored
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', repeat: true }));
  });
  assert.match(liveRegion.textContent, /Card 1 of 3: Warung Bakso Solo/);

  // ArrowRight on Card 1 (Savor)
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
  });
  assert.match(liveRegion.textContent, /Savored Warung Bakso Solo/);
  assert.match(liveRegion.textContent, /Card 2 of 3: Kopi Kenangan Senja/);

  // ArrowLeft on Card 2 (Reject)
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
  });
  assert.match(liveRegion.textContent, /Rejected Kopi Kenangan Senja/);
  assert.match(liveRegion.textContent, /Card 3 of 3: Sate Klathak Pak Bari/);

  // ArrowRight on Card 3 (Savor)
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
  });
  assert.match(liveRegion.textContent, /Savored Sate Klathak Pak Bari/);

  await new Promise((resolve) => setTimeout(resolve, 350));
  assert.deepEqual(
    completedWith.map((loc) => loc.id),
    ['loc-1', 'loc-3']
  );

  await unmount();
});

test('guards against duplicate swipes / rapid double-clicks on the same card index', async () => {
  const fetchCalls = [];
  let resolveRoomSwipe;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (url, options) => {
    if (String(url).includes('/api/auth/session')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ token: 'header.payload.signature', user_id: 'test-user' }),
      });
    }
    fetchCalls.push({ url, body: options?.body ? JSON.parse(options.body) : null });
    if (String(url).includes('/api/rooms/swipe')) {
      return new Promise((resolve) => {
        resolveRoomSwipe = () =>
          resolve({
            ok: true,
            status: 200,
            json: async () => ({ match: false }),
          });
      });
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
  };

  try {
    const { container, unmount } = await mountArena({
      roomId: 'ROOM42',
    });

    const savorBtn = container.querySelector('button.swipe-action-btn--savor');

    // Rapid double-click on the same card while async room swipe is still pending
    await act(async () => {
      savorBtn.click();
      savorBtn.click();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    });

    const roomSwipeCalls = fetchCalls.filter((c) => String(c.url).includes('/api/rooms/swipe'));
    assert.equal(roomSwipeCalls.length, 1, 'Only one swipe should be processed for the same card index');
    assert.equal(roomSwipeCalls[0].body.restaurant_id, 'loc-1');

    // Resolve the in-flight room swipe so card advances to index 1
    await act(async () => {
      resolveRoomSwipe();
    });

    const liveRegion = container.querySelector('[role="status"][aria-live="polite"]');
    assert.match(liveRegion.textContent, /Card 2 of 3: Kopi Kenangan Senja/);

    await unmount();
  } finally {
    globalThis.fetch = originalFetch;
  }
});
