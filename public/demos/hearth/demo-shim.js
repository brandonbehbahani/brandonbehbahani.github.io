/**
 * Hearth browser preview shim.
 *
 * Hearth's real UI talks to a local Rust server. This page has no server, so the shim
 * answers Hearth's read endpoints with sample data and turns every write into an
 * "Install Hearth" dialog. It must load before Hearth's own scripts.
 */
(() => {
  "use strict";

  const REPO_URL = "https://github.com/brandonbehbahani/hearth";
  const LOCAL_URL = "http://127.0.0.1:3000";
  const CIPHERSUITE = "ML-KEM-768+X25519 · ChaCha20 · ML-DSA-44";
  const BLOCKED_TEXT = "Preview mode — install Hearth locally to do this.";

  // Neither Hearth nor the portfolio ships a favicon; this avoids a /favicon.ico 404.
  const icon = document.createElement("link");
  icon.rel = "icon";
  icon.href = "data:,";
  document.head.appendChild(icon);

  // --- Sample data -------------------------------------------------------------------

  /** Deterministic PRNG, so every generated sample value is stable across polls. */
  function seededRandom(seed) {
    let state = 2166136261;
    for (const char of seed) {
      state = Math.imul(state ^ char.codePointAt(0), 16777619);
    }
    return () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function sampleString(seed, alphabet, length) {
    const random = seededRandom(seed);
    let out = "";
    while (out.length < length) out += alphabet[Math.floor(random() * alphabet.length)];
    return out;
  }

  const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";
  const hex = (seed, length = 64) => sampleString(seed, "0123456789abcdef", length);
  // Every v3 onion address ends in "d" because of its version byte.
  const onion = (seed) => `${sampleString(`onion:${seed}`, BASE32, 55)}d.onion`;

  // Matches the peer ID and onion address shown in the header of index.html.
  const SELF = {
    name: "Sam",
    peerId: `9f3ac27be481${hex("peer:sam", 52)}`,
    onion: "k7qm3vxdw2npz5tah6rfy4jcb7eouls3g5ixq2mkv6dtn4wap3zryhcd.onion",
  };

  function person(name) {
    if (name === SELF.name) return SELF;
    return { name, peerId: hex(`peer:${name}`), onion: onion(name) };
  }

  const LOADED_AT = Date.now();

  function timestamp(minutesAgo) {
    const date = new Date(LOADED_AT - minutesAgo * 60_000);
    return date.toISOString().slice(0, 19).replace("T", " ");
  }

  const HOUR = 60;
  const DAY = 24 * HOUR;

  // members:  [name, role, vouched by, joined epoch, verified, status]
  // messages: [author, minutes ago, epoch, content, shareable]
  const CIRCLE_SEEDS = [
    {
      name: "NEIGHBORHOOD",
      epoch: 6,
      lantern: true,
      members: [
        ["Maya", "steward", "Maya", 0, true],
        ["Sam", "member", "Maya", 1, true],
        ["Tomas", "member", "Maya", 2, true],
        ["Priya", "member", "Sam", 3, false],
        ["Dale", "member", "Tomas", 4, false, "evicted"],
        ["Wren", "member", "Priya", 6, false],
      ],
      messages: [
        [
          "Maya",
          3 * DAY + 5 * HOUR,
          4,
          "Welcome, everyone. This Circle is just our block: tools, storms, lost cats.",
        ],
        [
          "Tomas",
          3 * DAY + 4 * HOUR,
          4,
          "I have a generator and two spare fuel cans if the power goes out again.",
        ],
        [
          "Priya",
          2 * DAY + 7 * HOUR,
          4,
          "Did anyone else get that text claiming to be the water utility? It looked fake to me.",
        ],
        [
          "Maya",
          2 * DAY + 6 * HOUR,
          5,
          "Dale lost their phone, so I evicted the old device and the keys have rotated. I'll vouch Dale back in face to face.",
        ],
        [
          "Sam",
          DAY + 3 * HOUR,
          5,
          "Good call. I compared safety numbers with Maya and Tomas at the park.",
        ],
        ["Wren", 9 * HOUR, 6, "Hi all! Priya vouched me in. I'm at the corner house."],
        [
          "Maya",
          6 * HOUR,
          6,
          "Tool library is open Saturday 10 to 2. Bring back the long ladder if you have it!",
          true,
        ],
        ["Tomas", 95, 6, "Ladder is at my place. I'll bring it over."],
        ["Priya", 38, 6, "Extra tomatoes on my porch. Please take some."],
      ],
    },
    {
      name: "FAMILY",
      epoch: 3,
      lantern: false,
      members: [
        ["Sam", "steward", "Sam", 0, true],
        ["Mom", "member", "Sam", 1, true],
        ["Jonah", "member", "Sam", 2, true],
        ["Aunt Rosa", "member", "Mom", 3, false],
      ],
      messages: [
        ["Mom", 2 * DAY + 2 * HOUR, 2, "Is this thing working?"],
        ["Sam", 2 * DAY + HOUR, 2, "It works! No phone numbers, no accounts, just us."],
        [
          "Jonah",
          DAY + 8 * HOUR,
          2,
          "Can we move dinner to Sunday? I have a late shift on Saturday.",
        ],
        ["Mom", DAY + 7 * HOUR, 2, "Sunday is fine. I'm making the lentil soup."],
        ["Aunt Rosa", 11 * HOUR, 3, "Your mother got me on here. What can I bring?"],
        ["Sam", 10 * HOUR, 3, "Bread! And the photos from the lake, please."],
        [
          "Mom",
          52,
          3,
          "Soup recipe: 2 cups lentils, 1 onion, 3 carrots, cumin, lemon at the end. Simmer 40 minutes.",
          true,
        ],
      ],
    },
    {
      name: "BOOK CLUB",
      epoch: 4,
      lantern: true,
      members: [
        ["Wren", "steward", "Wren", 0, true],
        ["Ines", "member", "Wren", 1, false],
        ["Sam", "member", "Wren", 2, true],
        ["Theo", "member", "Ines", 3, false],
        ["Maya", "member", "Sam", 4, true],
      ],
      messages: [
        ["Wren", 6 * DAY, 3, "Next pick is The Dispossessed, chapters 1 to 4."],
        ["Theo", 5 * DAY + 3 * HOUR, 3, "Already on chapter 3. What an opening."],
        [
          "Ines",
          4 * DAY + 5 * HOUR,
          3,
          "I found two used copies, if anyone still needs one.",
          true,
        ],
        ["Maya", 2 * DAY + 4 * HOUR, 4, "I'll take one! Thanks for the vouch, Sam."],
        [
          "Sam",
          5 * HOUR,
          4,
          "[BRIDGE · NEIGHBORHOOD · by Maya]\nTool library is open Saturday 10 to 2. Bring back the long ladder if you have it!",
        ],
        [
          "Wren",
          4 * HOUR,
          4,
          "Perfect, that's next door to the cafe. Let's meet there after.",
        ],
        ["Theo", 24, 4, "Works for me. I'll save us the big table."],
      ],
    },
  ];

  const circles = [];
  const messagesByCircle = new Map();
  const lanternsByCircle = new Map();

  for (const seed of CIRCLE_SEEDS) {
    const circleId = hex(`circle:${seed.name}`, 32);
    circles.push({
      circle_id: circleId,
      name: seed.name,
      trust_policy: "member_vouch",
      ciphersuite: CIPHERSUITE,
      current_epoch: seed.epoch,
      members: seed.members.map(([name, role, voucher, joined, verified, status]) => ({
        circle_id: circleId,
        peer_id: person(name).peerId,
        onion_address: person(name).onion,
        display_name: name,
        signing_public_key: hex(`signing:${name}`),
        role,
        vouched_by: person(voucher).peerId,
        joined_epoch: joined,
        status: status ?? "active",
        verified,
      })),
    });
    messagesByCircle.set(
      circleId,
      seed.messages.map(([author, minutesAgo, epoch, content, shareable = false], i) => ({
        envelope_id: hex(`envelope:${seed.name}:${i}`, 32),
        circle_id: circleId,
        author_peer_id: person(author).peerId,
        author_name: author,
        content,
        client_timestamp: timestamp(minutesAgo),
        epoch,
        shareable,
      })),
    );
    lanternsByCircle.set(
      circleId,
      seed.lantern
        ? [
            {
              lantern_id: hex(`lantern:${seed.name}`, 32),
              circle_id: circleId,
              onion_address: onion(`lantern:${seed.name}`),
              auth_credential: "preview-sample-credential",
            },
          ]
        : [],
    );
  }

  /** 60 digits in 12 blocks of 5, four blocks per line. */
  function sampleSafetyNumber(seed) {
    const blocks = sampleString(seed, "0123456789", 60).match(/\d{5}/g);
    return [0, 4, 8].map((i) => blocks.slice(i, i + 4).join(" ")).join("\n");
  }

  /** Decorative QR-style pattern. It does not encode anything. */
  function sampleQrDataUri(seed) {
    const size = 29;
    const random = seededRandom(seed);
    const corners = [
      [0, 0],
      [size - 7, 0],
      [0, size - 7],
    ];
    const nearCorner = (x, y) =>
      corners.some(([cx, cy]) => Math.abs(x - cx - 3) <= 4 && Math.abs(y - cy - 3) <= 4);
    let path = "";
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const filled = random() < 0.48;
        if (filled && !nearCorner(x, y)) path += `M${x} ${y}h1v1h-1z`;
      }
    }
    for (const [x, y] of corners) {
      path += `M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5zM${x + 2} ${y + 2}h3v3h-3z`;
    }
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -3 ${size + 6} ${size + 6}" shape-rendering="crispEdges">` +
      `<path fill="#fff" d="M-3-3h${size + 6}v${size + 6}h-${size + 6}z"/>` +
      `<path fill="#070f0b" d="${path}"/></svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }

  // --- Fetch interception ------------------------------------------------------------

  function json(data) {
    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  function text(body, status) {
    return new Response(body, {
      status,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  function handleRead(path) {
    const [root, circleId, resource, peerId, detail, ...rest] = path
      .split("/")
      .filter(Boolean)
      .map(decodeURIComponent);
    const notFound = () => text("Not found in preview data.", 404);

    if (root !== "circles" || rest.length > 0) return notFound();
    if (!circleId) return json(circles);

    const circle = circles.find((c) => c.circle_id === circleId);
    if (!circle) return notFound();
    if (resource === "messages" && !peerId) return json(messagesByCircle.get(circleId));
    if (resource === "lanterns" && !peerId) return json(lanternsByCircle.get(circleId));
    if (resource === "members" && detail === "safety-number") {
      const member = circle.members.find((m) => m.peer_id === peerId);
      if (!member) return notFound();
      return json({
        safety_number: sampleSafetyNumber(`safety:${peerId}`),
        qr_svg_data_uri: sampleQrDataUri(`qr:${peerId}`),
        verified: member.verified,
      });
    }
    return notFound();
  }

  const WRITE_ACTIONS = [
    [/^\/circles\/?$/, "Creating a Circle"],
    [/^\/circles\/join\/?$/, "Joining a Circle"],
    [/^\/circles\/[^/]+\/messages\/?$/, "Sending messages"],
    [/^\/circles\/[^/]+\/invite\/?$/, "Issuing an invite"],
    [/^\/circles\/[^/]+\/remove\/?$/, "Evicting a member"],
    [/^\/circles\/[^/]+\/members\/[^/]+\/verify\/?$/, "Changing a member's verification"],
    [/^\/circles\/[^/]+\/lanterns\/?$/, "Attaching a Lantern relay"],
    [/^\/circles\/[^/]+\/bridge-share\/?$/, "Bridging a message to another Circle"],
    [/^\/bridges\/introduction\/?$/, "Issuing a Bridge introduction"],
    [/^\/bridges\/verify-introduction\/?$/, "Verifying a Bridge introduction"],
  ];

  const realFetch = window.fetch.bind(window);

  window.fetch = async (input, init) => {
    const isRequest = input instanceof Request;
    const url = new URL(isRequest ? input.url : String(input), window.location.href);
    const isHearthEndpoint =
      url.origin === window.location.origin &&
      /^\/(circles|bridges)(\/|$)/.test(url.pathname);
    if (!isHearthEndpoint) return realFetch(input, init);

    const method = (init?.method ?? (isRequest ? input.method : "GET")).toUpperCase();
    if (method === "GET") return handleRead(url.pathname);

    const action = WRITE_ACTIONS.find(([pattern]) => pattern.test(url.pathname));
    openInstallDialog(action ? action[1] : "This action");
    return text(BLOCKED_TEXT, 403);
  };

  // --- Install dialog ----------------------------------------------------------------

  const DIALOG_HTML = `
    <div class="demo-dialog" role="dialog" aria-modal="true" aria-labelledby="demo-dialog-title" aria-describedby="demo-dialog-intro">
      <div class="demo-dialog-head">
        <h2 id="demo-dialog-title">Install Hearth</h2>
        <button type="button" class="demo-btn" data-demo-close>Close</button>
      </div>
      <p class="demo-dialog-action" data-demo-action hidden></p>
      <p id="demo-dialog-intro">
        This page is a preview of Hearth's real interface with sample data. Hearth runs
        locally on your machine: peer-to-peer over an embedded Arti Tor onion service, with a
        local SQLite vault and no central server. Sending messages, creating or joining
        Circles, issuing invites and syncing all need the local app.
      </p>
      <p><strong>Requires:</strong> Rust 1.91+ (installed with rustup).</p>
      <ol class="demo-steps">
        <li>
          <span>Get the source</span>
          <div class="demo-code">
            <pre><code>git clone ${REPO_URL}.git</code></pre>
            <button type="button" class="demo-btn" data-demo-copy aria-label="Copy clone command">Copy</button>
          </div>
        </li>
        <li>
          <span>Build and run it</span>
          <div class="demo-code">
            <pre><code>cd hearth
cargo run</code></pre>
            <button type="button" class="demo-btn" data-demo-copy aria-label="Copy run command">Copy</button>
          </div>
        </li>
        <li>
          <span>Open it in your browser</span>
          <div class="demo-code">
            <pre><code>${LOCAL_URL}</code></pre>
            <button type="button" class="demo-btn" data-demo-copy aria-label="Copy local address">Copy</button>
          </div>
        </li>
      </ol>
      <details>
        <summary>Optional: encrypt the vault with a passphrase</summary>
        <p>Set <code>HEARTH_PASSPHRASE</code> in the same terminal before <code>cargo run</code>.</p>
        <span>macOS / Linux</span>
        <div class="demo-code">
          <pre><code>export HEARTH_PASSPHRASE="..."</code></pre>
          <button type="button" class="demo-btn" data-demo-copy aria-label="Copy macOS and Linux passphrase command">Copy</button>
        </div>
        <span>Windows PowerShell</span>
        <div class="demo-code">
          <pre><code>$env:HEARTH_PASSPHRASE = "..."</code></pre>
          <button type="button" class="demo-btn" data-demo-copy aria-label="Copy PowerShell passphrase command">Copy</button>
        </div>
      </details>
      <a class="demo-btn demo-btn-primary" href="${REPO_URL}" target="_blank" rel="noopener">View Hearth on GitHub ↗</a>
      <div class="demo-sr-only" role="status" data-demo-status></div>
    </div>`;

  let backdrop = null;
  let returnFocusTo = null;

  async function copyText(value) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      return false;
    }
  }

  async function handleCopy(button) {
    const code = button.parentElement.querySelector("code");
    const copied = await copyText(code.textContent);
    if (!copied) window.getSelection().selectAllChildren(code);
    button.textContent = copied ? "Copied" : "Selected";
    backdrop.querySelector("[data-demo-status]").textContent = copied
      ? "Copied to clipboard."
      : "Copying is blocked. The text is selected, so you can copy it yourself.";
    window.setTimeout(() => {
      button.textContent = "Copy";
    }, 1800);
  }

  function handleDialogKeydown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeInstallDialog();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...backdrop.querySelectorAll("button, a[href], summary")].filter(
      (el) => el.getClientRects().length > 0,
    );
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (!backdrop.contains(active)) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function buildDialog() {
    backdrop = document.createElement("div");
    backdrop.className = "demo-backdrop";
    backdrop.hidden = true;
    backdrop.innerHTML = DIALOG_HTML;
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop || event.target.closest("[data-demo-close]")) {
        closeInstallDialog();
        return;
      }
      const copyButton = event.target.closest("[data-demo-copy]");
      if (copyButton) handleCopy(copyButton);
    });
    document.body.appendChild(backdrop);
  }

  function openInstallDialog(action) {
    if (!backdrop) buildDialog();
    const actionEl = backdrop.querySelector("[data-demo-action]");
    actionEl.hidden = !action;
    actionEl.textContent = action ? `${action} requires running Hearth locally.` : "";

    if (backdrop.hidden) {
      returnFocusTo = document.activeElement;
      backdrop.hidden = false;
      document.addEventListener("keydown", handleDialogKeydown);
    }
    backdrop.firstElementChild.scrollTop = 0;
    backdrop.querySelector("[data-demo-close]").focus();
  }

  function closeInstallDialog() {
    backdrop.hidden = true;
    document.removeEventListener("keydown", handleDialogKeydown);
    // Hearth re-renders its lists while polling, so the original trigger may be gone.
    const canRestore = returnFocusTo?.isConnected && returnFocusTo !== document.body;
    const installButton = document.getElementById("demo-install-btn");
    (canRestore ? returnFocusTo : installButton)?.focus();
    returnFocusTo = null;
  }

  document.addEventListener("DOMContentLoaded", () => {
    const installButton = document.getElementById("demo-install-btn");
    installButton?.addEventListener("click", () => openInstallDialog());
  });
})();
