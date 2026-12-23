let activeCircleId = null;
let cachedCircles = [];
let shouldAutoScroll = true;
let activeSafetyTarget = null;

function setFeedback(text, isError = false) {
    const el = document.getElementById('circle-feedback');
    if (!el) return;
    el.textContent = text;
    el.className = isError ? 'feedback feedback-error' : 'feedback feedback-ok';
}

function scrollToBottom() {
    const feed = document.getElementById('message-feed');
    if (feed && shouldAutoScroll) {
        feed.scrollTop = feed.scrollHeight;
    }
}

function shortId(id) {
    if (!id) return '—';
    return id.length > 10 ? id.slice(0, 10) + '…' : id;
}

function showQrBox(title, uri, qrDataUri) {
    const box = document.getElementById('invite-box');
    const titleEl = document.getElementById('invite-box-title');
    const out = document.getElementById('invite-uri-output');
    const img = document.getElementById('invite-qr-img');
    if (!box || !out) return;

    titleEl.textContent = title;
    out.value = uri;
    if (qrDataUri && img) {
        img.src = qrDataUri;
        img.classList.remove('hidden');
    } else if (img) {
        img.classList.add('hidden');
    }
    box.classList.remove('hidden');
}

function renderCircles() {
    const list = document.getElementById('circle-list');
    if (!list) return;
    list.textContent = '';

    if (cachedCircles.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'muted';
        empty.textContent = 'No Circles yet.';
        list.appendChild(empty);
        return;
    }

    for (const item of cachedCircles) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = item.circle_id === activeCircleId ? 'circle-item active' : 'circle-item';

        const nameEl = document.createElement('span');
        nameEl.className = 'circle-item-name';
        nameEl.textContent = item.name;

        const metaEl = document.createElement('span');
        metaEl.className = 'circle-item-meta';
        const activeCount = (item.members || []).filter((m) => m.status === 'active').length;
        metaEl.textContent = `E${item.current_epoch} · ${activeCount}`;

        btn.appendChild(nameEl);
        btn.appendChild(metaEl);
        btn.addEventListener('click', () => selectCircle(item.circle_id));
        list.appendChild(btn);
    }
}

function renderMembersPanel(circle) {
    const panel = document.getElementById('members-panel');
    if (!panel) return;
    panel.textContent = '';

    if (!circle) return;

    const title = document.createElement('div');
    title.className = 'members-title';
    title.textContent = `MEMBERS (${circle.members.length}) — POLICY: ${circle.trust_policy.toUpperCase()}`;
    panel.appendChild(title);

    for (const m of circle.members) {
        const row = document.createElement('div');
        row.className = m.status === 'evicted' ? 'member-row evicted' : 'member-row';

        const info = document.createElement('div');
        info.className = 'member-info';
        const vouchedText = m.vouched_by === m.peer_id ? 'founder' : `vouched by ${shortId(m.vouched_by)}`;
        const verTag = m.verified ? ' · ✓ VERIFIED' : '';
        info.textContent = `${m.display_name} [${m.role}] · ${m.status} · E${m.joined_epoch} · ${vouchedText}${verTag}`;
        row.appendChild(info);

        if (m.status === 'active') {
            const actions = document.createElement('div');
            actions.className = 'member-actions';

            const safetyBtn = document.createElement('button');
            safetyBtn.type = 'button';
            safetyBtn.className = 'mini-btn';
            safetyBtn.textContent = m.verified ? 'Verified' : 'Safety #';
            safetyBtn.addEventListener('click', () => openSafetyNumber(circle.circle_id, m));
            actions.appendChild(safetyBtn);

            const introBtn = document.createElement('button');
            introBtn.type = 'button';
            introBtn.className = 'mini-btn';
            introBtn.textContent = 'Bridge Intro';
            introBtn.addEventListener('click', () => issueBridgeIntro(circle.circle_id, m));
            actions.appendChild(introBtn);

            if (m.role !== 'steward') {
                const evictBtn = document.createElement('button');
                evictBtn.type = 'button';
                evictBtn.className = 'evict-btn';
                evictBtn.textContent = 'Evict';
                evictBtn.addEventListener('click', () => evictMember(circle.circle_id, m.peer_id));
                actions.appendChild(evictBtn);
            }

            row.appendChild(actions);
        }

        panel.appendChild(row);
    }
}

async function openSafetyNumber(circleId, member) {
    try {
        const res = await fetch(
            `/circles/${encodeURIComponent(circleId)}/members/${encodeURIComponent(member.peer_id)}/safety-number`
        );
        if (!res.ok) {
            setFeedback(await res.text(), true);
            return;
        }
        const data = await res.json();
        activeSafetyTarget = { circleId, peerId: member.peer_id, verified: data.verified };

        document.getElementById('safety-box-title').textContent =
            `SAFETY NUMBER WITH ${member.display_name.toUpperCase()} (${data.verified ? 'VERIFIED' : 'UNVERIFIED'})`;
        document.getElementById('safety-number-output').textContent = data.safety_number;
        document.getElementById('safety-qr-img').src = data.qr_svg_data_uri;
        document.getElementById('toggle-verified-btn').textContent = data.verified
            ? 'Unmark Verified'
            : 'Mark Verified';
        document.getElementById('safety-box').classList.remove('hidden');
    } catch (e) {
        setFeedback(`Failed to compute safety number: ${e}`, true);
    }
}

async function issueBridgeIntro(circleId, member) {
    try {
        const res = await fetch('/bridges/introduction', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                source_circle_id: circleId,
                introduced_peer_id: member.peer_id,
                note: `Trusted member from Circle`,
                ttl_secs: 86400 * 7,
            }),
        });
        if (!res.ok) {
            setFeedback(await res.text(), true);
            return;
        }
        const data = await res.json();
        showQrBox(
            `CROSS-CIRCLE VOUCHED INTRODUCTION FOR ${member.display_name.toUpperCase()}:`,
            data.intro_uri,
            data.qr_svg_data_uri
        );
        setFeedback(`Issued signed Bridge Introduction for ${member.display_name}.`);
    } catch (e) {
        setFeedback(`Failed to issue introduction: ${e}`, true);
    }
}

function renderMessages(messages) {
    const feed = document.getElementById('message-feed');
    if (!feed) return;

    const distanceFromBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight;
    shouldAutoScroll = distanceFromBottom < 120;

    feed.textContent = '';
    if (messages.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'message muted';
        const sys = document.createElement('span');
        sys.className = 'user';
        sys.textContent = 'CIRCLE';
        const txt = document.createElement('span');
        txt.className = 'text';
        txt.textContent = 'No messages in this Circle yet. Messages are encrypted with hybrid PQ MLS and synced on a steady cover-traffic cadence.';
        empty.appendChild(sys);
        empty.appendChild(txt);
        feed.appendChild(empty);
        return;
    }

    for (const msg of messages) {
        const row = document.createElement('div');
        row.className = msg.content.startsWith('[BRIDGE') ? 'message is-bridged' : 'message';

        const user = document.createElement('span');
        user.className = 'user';
        user.textContent = msg.author_name;
        user.title = `Peer ID: ${msg.author_peer_id}`;

        const ts = document.createElement('span');
        ts.className = 'timestamp';
        ts.textContent = `[E${msg.epoch}] ${msg.client_timestamp}`;

        const body = document.createElement('div');
        body.className = 'text';
        body.textContent = `🔒 ${msg.content}`;

        row.appendChild(user);
        row.appendChild(ts);
        row.appendChild(body);

        if (msg.shareable && cachedCircles.length > 1) {
            const bridgeSelect = document.createElement('select');
            bridgeSelect.className = 'bridge-select';
            const placeholder = document.createElement('option');
            placeholder.value = '';
            placeholder.textContent = 'Bridge →';
            bridgeSelect.appendChild(placeholder);
            for (const c of cachedCircles) {
                if (c.circle_id === activeCircleId) continue;
                const opt = document.createElement('option');
                opt.value = c.circle_id;
                opt.textContent = c.name;
                bridgeSelect.appendChild(opt);
            }
            bridgeSelect.addEventListener('change', async () => {
                const targetId = bridgeSelect.value;
                if (!targetId) return;
                bridgeSelect.value = '';
                await bridgeMessage(activeCircleId, msg.envelope_id, targetId);
            });
            row.appendChild(bridgeSelect);
        }

        feed.appendChild(row);
    }

    scrollToBottom();
}

async function bridgeMessage(sourceCircleId, sourceEnvelopeId, targetCircleId) {
    const authorInput = document.getElementById('circle-author-input');
    const bridgerName = (authorInput && authorInput.value.trim()) || 'Member';
    try {
        const res = await fetch(`/circles/${encodeURIComponent(sourceCircleId)}/bridge-share`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                source_envelope_id: sourceEnvelopeId,
                target_circle_id: targetCircleId,
                bridger_name: bridgerName,
                include_author: true,
            }),
        });
        if (!res.ok) {
            setFeedback(await res.text(), true);
            return;
        }
        setFeedback('Bridged consent-marked message into target Circle.');
    } catch (e) {
        setFeedback(`Bridge failed: ${e}`, true);
    }
}

async function refreshLanterns() {
    if (!activeCircleId) return;
    const list = document.getElementById('lantern-list');
    if (!list) return;
    try {
        const res = await fetch(`/circles/${encodeURIComponent(activeCircleId)}/lanterns`);
        if (!res.ok) return;
        const lanterns = await res.json();
        list.textContent = '';
        if (lanterns.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'muted';
            empty.textContent = 'No Lantern relays attached yet. Run `cargo run -- --mode lantern` on an always-on host to add one.';
            list.appendChild(empty);
            return;
        }
        for (const l of lanterns) {
            const row = document.createElement('div');
            row.className = 'member-row';
            row.textContent = `🏮 ${l.onion_address}`;
            list.appendChild(row);
        }
    } catch (_) {
        // Ignore transient errors
    }
}

async function refreshCircles() {
    try {
        const res = await fetch('/circles');
        if (!res.ok) return;
        cachedCircles = await res.json();
        renderCircles();

        if (!activeCircleId && cachedCircles.length > 0) {
            selectCircle(cachedCircles[0].circle_id);
        } else if (activeCircleId) {
            const current = cachedCircles.find((c) => c.circle_id === activeCircleId);
            if (current) {
                updateActiveCircleHeader(current);
                renderMembersPanel(current);
            }
        }
    } catch (_) {
        // Ignore transient local polling errors
    }
}

function updateActiveCircleHeader(circle) {
    const nameEl = document.getElementById('active-circle-name');
    const metaEl = document.getElementById('active-circle-meta');
    const inviteBtn = document.getElementById('issue-invite-btn');
    const lanternsBtn = document.getElementById('toggle-lanterns-btn');
    const membersBtn = document.getElementById('toggle-members-btn');
    const msgInput = document.getElementById('circle-msg-input');
    const sendBtn = document.getElementById('circle-send-btn');

    if (!circle) return;
    nameEl.textContent = circle.name;
    metaEl.textContent = `Epoch ${circle.current_epoch} · ${circle.trust_policy} · ${circle.ciphersuite}`;
    inviteBtn.disabled = false;
    if (lanternsBtn) lanternsBtn.disabled = false;
    membersBtn.disabled = false;
    msgInput.disabled = false;
    msgInput.placeholder = `Message #${circle.name} (hybrid PQ encrypted, batched sync)...`;
    sendBtn.disabled = false;
}

async function selectCircle(circleId) {
    activeCircleId = circleId;
    renderCircles();
    const circle = cachedCircles.find((c) => c.circle_id === circleId);
    updateActiveCircleHeader(circle);
    renderMembersPanel(circle);
    await refreshLanterns();
    await refreshActiveMessages();
}

async function refreshActiveMessages() {
    if (!activeCircleId) return;
    try {
        const res = await fetch(`/circles/${encodeURIComponent(activeCircleId)}/messages`);
        if (!res.ok) return;
        const msgs = await res.json();
        renderMessages(msgs);
    } catch (_) {
        // Ignore transient errors
    }
}

async function evictMember(circleId, peerId) {
    try {
        const res = await fetch(`/circles/${encodeURIComponent(circleId)}/remove`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ peer_id: peerId }),
        });
        if (!res.ok) {
            setFeedback(await res.text(), true);
            return;
        }
        setFeedback('Member evicted; MLS epoch rotated & Tor client auth revoked.');
        await refreshCircles();
    } catch (e) {
        setFeedback(`Eviction failed: ${e}`, true);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const createForm = document.getElementById('create-circle-form');
    const joinForm = document.getElementById('join-circle-form');
    const verifyIntroForm = document.getElementById('verify-intro-form');
    const chatForm = document.getElementById('circle-chat-form');
    const issueInviteBtn = document.getElementById('issue-invite-btn');
    const toggleLanternsBtn = document.getElementById('toggle-lanterns-btn');
    const toggleMembersBtn = document.getElementById('toggle-members-btn');
    const copyInviteBtn = document.getElementById('copy-invite-btn');
    const closeInviteBtn = document.getElementById('close-invite-btn');
    const closeSafetyBtn = document.getElementById('close-safety-btn');
    const toggleVerifiedBtn = document.getElementById('toggle-verified-btn');
    const inviteBox = document.getElementById('invite-box');
    const safetyBox = document.getElementById('safety-box');
    const inviteOutput = document.getElementById('invite-uri-output');
    const lanternsPanel = document.getElementById('lanterns-panel');
    const attachLanternForm = document.getElementById('attach-lantern-form');
    const membersPanel = document.getElementById('members-panel');
    const authorInput = document.getElementById('circle-author-input');

    const savedName = localStorage.getItem('hearth_display_name');
    if (savedName && authorInput) {
        authorInput.value = savedName;
    }

    // Night (Dark) / Day (Light) Wilderness Flyover + Theme toggle
    const themeBtn = document.getElementById('theme-mode-btn');
    let currentTheme = localStorage.getItem('hearth_theme_mode') || 'night';
    const applyThemeMode = () => {
        document.body.setAttribute('data-theme', currentTheme);
        localStorage.setItem('hearth_theme_mode', currentTheme);
        if (themeBtn) {
            themeBtn.textContent = currentTheme === 'day' ? 'MODE: DAY' : 'MODE: NIGHT';
        }
        window.dispatchEvent(new CustomEvent('hearth-theme-change', { detail: { theme: currentTheme } }));
    };
    applyThemeMode();
    if (themeBtn) {
        themeBtn.addEventListener('click', () => {
            currentTheme = currentTheme === 'night' ? 'day' : 'night';
            applyThemeMode();
        });
    }

    // Greenhouse Signal Glitchcore intensity toggle (defaults to MAX corrupted)
    const glitchModes = [
        { key: 'corrupted', label: 'GLITCH: MAX' },
        { key: 'balanced', label: 'GLITCH: MID' },
        { key: 'calm', label: 'GLITCH: CALM' },
    ];
    const glitchBtn = document.getElementById('glitch-mode-btn');
    const savedGlitch = localStorage.getItem('hearth_glitch_mode') || 'corrupted';
    let glitchIdx = Math.max(0, glitchModes.findIndex((m) => m.key === savedGlitch));
    const applyGlitchMode = () => {
        const mode = glitchModes[glitchIdx];
        document.body.setAttribute('data-glitch', mode.key);
        localStorage.setItem('hearth_glitch_mode', mode.key);
        if (glitchBtn) glitchBtn.textContent = mode.label;
    };
    applyGlitchMode();
    if (glitchBtn) {
        glitchBtn.addEventListener('click', () => {
            glitchIdx = (glitchIdx + 1) % glitchModes.length;
            applyGlitchMode();
        });
    }

    if (createForm) {
        createForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const name = document.getElementById('circle-name-input').value.trim();
            const displayName = document.getElementById('creator-name-input').value.trim();
            if (!name || !displayName) return;

            localStorage.setItem('hearth_display_name', displayName);
            if (authorInput) authorInput.value = displayName;

            const res = await fetch('/circles', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, display_name: displayName }),
            });
            if (!res.ok) {
                setFeedback(await res.text(), true);
                return;
            }
            const created = await res.json();
            createForm.reset();
            setFeedback(`Created Circle "${created.name}".`);
            await refreshCircles();
            await selectCircle(created.circle_id);
        });
    }

    if (joinForm) {
        joinForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const inviteUri = document.getElementById('invite-uri-input').value.trim();
            const displayName = document.getElementById('join-name-input').value.trim();
            if (!inviteUri || !displayName) return;

            localStorage.setItem('hearth_display_name', displayName);
            if (authorInput) authorInput.value = displayName;
            setFeedback('Connecting over Tor to redeem MemberVouch invite...');

            const res = await fetch('/circles/join', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ invite_uri: inviteUri, display_name: displayName }),
            });
            if (!res.ok) {
                setFeedback(await res.text(), true);
                return;
            }
            const joined = await res.json();
            joinForm.reset();
            setFeedback(`Joined Circle "${joined.name}" at Epoch ${joined.current_epoch}.`);
            await refreshCircles();
            await selectCircle(joined.circle_id);
        });
    }

    if (verifyIntroForm) {
        verifyIntroForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const input = document.getElementById('verify-intro-uri');
            const out = document.getElementById('verify-intro-result');
            const uri = input.value.trim();
            if (!uri) return;
            const res = await fetch('/bridges/verify-introduction', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ intro_uri: uri }),
            });
            if (!res.ok) {
                out.textContent = await res.text();
                out.className = 'feedback feedback-error';
                return;
            }
            const intro = await res.json();
            out.textContent = `✓ VALID VOUCH: ${intro.introduced_display_name} (${shortId(intro.introduced_peer_id)}) from "${intro.source_circle_label}" — vouched by ${shortId(intro.vouched_by_peer_id)}`;
            out.className = 'feedback feedback-ok';
        });
    }

    if (issueInviteBtn) {
        issueInviteBtn.addEventListener('click', async () => {
            if (!activeCircleId) return;
            const res = await fetch(`/circles/${encodeURIComponent(activeCircleId)}/invite`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ttl_secs: 86400 }),
            });
            if (!res.ok) {
                setFeedback(await res.text(), true);
                return;
            }
            const data = await res.json();
            showQrBox(
                'SINGLE-USE MEMBERVOUCH INVITE (INCLUDES TOR CLIENT AUTH):',
                data.invite_uri,
                data.qr_svg_data_uri
            );
            setFeedback('Issued single-use MemberVouch invite + QR code (valid 24h).');
        });
    }

    if (copyInviteBtn) {
        copyInviteBtn.addEventListener('click', async () => {
            if (inviteOutput && inviteOutput.value) {
                await navigator.clipboard.writeText(inviteOutput.value);
                setFeedback('URI copied to clipboard.');
            }
        });
    }

    if (closeInviteBtn) {
        closeInviteBtn.addEventListener('click', () => inviteBox.classList.add('hidden'));
    }

    if (closeSafetyBtn && safetyBox) {
        closeSafetyBtn.addEventListener('click', () => safetyBox.classList.add('hidden'));
    }

    if (toggleVerifiedBtn) {
        toggleVerifiedBtn.addEventListener('click', async () => {
            if (!activeSafetyTarget) return;
            const nextState = !activeSafetyTarget.verified;
            const res = await fetch(
                `/circles/${encodeURIComponent(activeSafetyTarget.circleId)}/members/${encodeURIComponent(activeSafetyTarget.peerId)}/verify`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ verified: nextState }),
                }
            );
            if (!res.ok) {
                setFeedback(await res.text(), true);
                return;
            }
            activeSafetyTarget.verified = nextState;
            toggleVerifiedBtn.textContent = nextState ? 'Unmark Verified' : 'Mark Verified';
            setFeedback(nextState ? 'Member marked cryptographically verified.' : 'Verification cleared.');
            await refreshCircles();
        });
    }

    if (toggleLanternsBtn && lanternsPanel) {
        toggleLanternsBtn.addEventListener('click', () => {
            lanternsPanel.classList.toggle('hidden');
            refreshLanterns();
        });
    }

    if (attachLanternForm) {
        attachLanternForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!activeCircleId) return;
            const onionInput = document.getElementById('lantern-onion-input');
            const onionAddress = onionInput.value.trim();
            if (!onionAddress) return;
            const res = await fetch(`/circles/${encodeURIComponent(activeCircleId)}/lanterns`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ onion_address: onionAddress }),
            });
            if (!res.ok) {
                setFeedback(await res.text(), true);
                return;
            }
            onionInput.value = '';
            setFeedback('Attached zero-knowledge Lantern relay to Circle.');
            await refreshLanterns();
        });
    }

    if (toggleMembersBtn) {
        toggleMembersBtn.addEventListener('click', () => membersPanel.classList.toggle('hidden'));
    }

    if (chatForm) {
        chatForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!activeCircleId) return;
            const msgInput = document.getElementById('circle-msg-input');
            const shareableInput = document.getElementById('circle-shareable-input');
            const content = msgInput.value.trim();
            const authorName = (authorInput && authorInput.value.trim()) || 'Member';
            const shareable = Boolean(shareableInput && shareableInput.checked);
            if (!content) return;

            localStorage.setItem('hearth_display_name', authorName);
            const res = await fetch(`/circles/${encodeURIComponent(activeCircleId)}/messages`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ author_name: authorName, content, shareable }),
            });
            if (!res.ok) {
                setFeedback(await res.text(), true);
                return;
            }
            msgInput.value = '';
            if (shareableInput) shareableInput.checked = false;
            await refreshActiveMessages();
        });
    }

    refreshCircles();
    setInterval(refreshCircles, 5000);
    setInterval(refreshActiveMessages, 2500);
});
