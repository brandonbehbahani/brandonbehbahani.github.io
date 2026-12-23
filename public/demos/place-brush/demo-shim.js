/*
 * Place Brush preview: demo-only behavior on top of the original page.
 * Everything is local (memory + localStorage). No Firebase, Stripe or API keys.
 */
(function () {
  "use strict";

  var STORAGE_KEY = "place-brush-demo-v1";
  var CELL = 0.0009; // degrees, the grid size used by Place Brush
  var PAINT_RADIUS_M = 300;
  var MIN_PAINT_ZOOM = 15; // below this, cells are too small to hit
  var MAX_GRID_CELLS = 4000;
  var ME = "You";
  var PAINTERS = ["Maya", "Theo", "Priya", "Jonas", "Lucía"];

  var PALETTE = [
    ["Red", "#e23b3b"],
    ["Orange", "#f28a2e"],
    ["Yellow", "#f7cf3d"],
    ["Green", "#3fa34d"],
    ["Teal", "#1fa7a0"],
    ["Sky blue", "#58b7ee"],
    ["Blue", "#2463c9"],
    ["Purple", "#7b4bc4"],
    ["Pink", "#ee7fb1"],
    ["Brown", "#8a5a36"],
    ["White", "#ffffff"],
    ["Black", "#20242a"],
  ];

  // Sample art. Each character is one cell; the first line is the northern edge.
  var ART_COLORS = { S: "#58b7ee", B: "#2463c9", G: "#3fa34d", W: "#ffffff", Y: "#f7cf3d", O: "#f28a2e" };
  var PLANET = {
    top: 57234,
    left: -106,
    rows: [
      "....SWWWB....",
      "..SSGGGSBBB..",
      ".SSGGGGGSBBB.",
      ".SGGGGSSGGBB.",
      "YSSGGSSGGGGBY",
      "YYSSGSSSGGBYY",
      ".OYYYYYYYYYO.",
      "..OOOOOOOOO..",
      "....SWWBB....",
    ],
  };
  // The simulated painters fill this heart in, one cell at a time.
  var HEART = {
    top: 57236,
    left: -91,
    rows: [".XX.XX.", "XXXXXXX", "XXXXXXX", ".XXXXX.", "..XXX..", "...X..."],
  };
  var HEART_COLORS = ["#e23b3b", "#ee7fb1"];
  var ART_CENTER = cellCenter(57230, -99);
  var START_GPS = cellCenter(57227, -93);

  function byId(id) {
    return document.getElementById(id);
  }

  function pick(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  /* ---------- Status message ---------- */

  var statusEl = byId("demo-status");
  var statusTimer;

  function say(message) {
    statusEl.textContent = message;
    statusEl.classList.add("is-visible");
    clearTimeout(statusTimer);
    statusTimer = setTimeout(function () {
      statusEl.classList.remove("is-visible");
    }, 3500);
  }

  /* ---------- Source page: names it calls but never defines ---------- */

  window.navigateTo = function (page) {
    byId("home-page").classList.toggle("hidden", page !== "home");
    byId("contact-page").classList.toggle("hidden", page !== "contact");
  };

  document.querySelector("#contact-page form").addEventListener("submit", function (event) {
    event.preventDefault();
    say("Demo mode — messages aren't sent");
  });

  document.querySelector("#header a").addEventListener("click", function (event) {
    event.preventDefault();
    window.navigateTo("home");
  });

  /* ---------- Demo mode modal ---------- */

  var modal = byId("demo-modal");
  document.querySelectorAll("[data-demo-modal]").forEach(function (button) {
    button.addEventListener("click", function () {
      modal.showModal();
    });
  });
  modal.addEventListener("click", function (event) {
    if (event.target !== modal) return;
    var box = modal.getBoundingClientRect();
    var inside =
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom;
    if (!inside) modal.close();
  });

  /* ---------- Map ---------- */

  var L = window.L;
  var map = window.map;
  if (!L || !map || typeof map.setView !== "function") {
    say("The map couldn't load. Check your connection and reload the page.");
    return;
  }

  /* ---------- Grid math ---------- */

  function cellAt(lat, lng) {
    return { row: Math.floor(lat / CELL), col: Math.floor(lng / CELL) };
  }

  function cellId(row, col) {
    return row + ":" + col;
  }

  function cellCenter(row, col) {
    return { lat: (row + 0.5) * CELL, lng: (col + 0.5) * CELL };
  }

  function cellBounds(row, col) {
    return [
      [row * CELL, col * CELL],
      [(row + 1) * CELL, (col + 1) * CELL],
    ];
  }

  function haversine(a, b) {
    var rad = Math.PI / 180;
    var sinLat = Math.sin(((b.lat - a.lat) * rad) / 2);
    var sinLng = Math.sin(((b.lng - a.lng) * rad) / 2);
    var h =
      sinLat * sinLat + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * sinLng * sinLng;
    return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function inRange(row, col) {
    return haversine(state.gps, cellCenter(row, col)) <= PAINT_RADIUS_M;
  }

  /* ---------- State ---------- */

  function eachArtCell(art, visit) {
    art.rows.forEach(function (line, y) {
      line.split("").forEach(function (code, x) {
        if (code !== ".") visit(art.top - y, art.left + x, code);
      });
    });
  }

  function seedState() {
    var cells = {};
    eachArtCell(PLANET, function (row, col, code) {
      cells[cellId(row, col)] = {
        color: ART_COLORS[code],
        by: PAINTERS[Math.abs(row * 3 + col) % PAINTERS.length],
      };
    });
    // Start the heart so there is something to finish.
    eachArtCell(HEART, function (row, col) {
      if (row <= HEART.top - 3) cells[cellId(row, col)] = { color: HEART_COLORS[0], by: "Maya" };
    });
    return { cells: cells, gps: START_GPS, color: PALETTE[0][1] };
  }

  function isColor(value) {
    return PALETTE.some(function (entry) {
      return entry[1] === value;
    });
  }

  function loadState() {
    var fresh = seedState();
    try {
      var saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (!saved || !saved.cells || typeof saved.cells !== "object") return fresh;
      var cells = {};
      Object.keys(saved.cells).forEach(function (id) {
        var cell = saved.cells[id];
        if (/^-?\d+:-?\d+$/.test(id) && cell && isColor(cell.color)) {
          cells[id] = { color: cell.color, by: String(cell.by) };
        }
      });
      var gps = saved.gps;
      var gpsOk = gps && Number.isFinite(gps.lat) && Number.isFinite(gps.lng);
      return {
        cells: cells,
        gps: gpsOk ? { lat: gps.lat, lng: gps.lng } : fresh.gps,
        color: isColor(saved.color) ? saved.color : fresh.color,
      };
    } catch {
      return fresh;
    }
  }

  var state = loadState();
  var savedGps = state.gps; // a real location is never written to storage
  var erasing = false;
  var moving = false;

  function save() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ cells: state.cells, gps: savedGps, color: state.color }),
      );
    } catch {
      // Storage is blocked or full: painting still works until the page closes.
    }
  }

  /* ---------- Layers (none of these panes intercept clicks) ---------- */

  function addPane(name, zIndex) {
    var pane = map.createPane(name);
    pane.style.zIndex = zIndex;
    pane.style.pointerEvents = "none";
    return name;
  }

  var gridCanvas = L.canvas({ pane: addPane("demoGrid", 405) });
  var paintCanvas = L.canvas({ pane: addPane("demoPaint", 410) });
  addPane("demoRange", 415);

  var gridLayer = L.layerGroup().addTo(map);
  var painted = {};

  function drawCell(id) {
    if (painted[id]) {
      painted[id].remove();
      delete painted[id];
    }
    var cell = state.cells[id];
    if (!cell) return;
    var parts = id.split(":").map(Number);
    painted[id] = L.rectangle(cellBounds(parts[0], parts[1]), {
      renderer: paintCanvas,
      interactive: false,
      color: "#ffffff",
      weight: 1,
      opacity: 0.45,
      fillColor: cell.color,
      fillOpacity: 0.82,
    }).addTo(map);
  }

  function drawAllCells() {
    Object.keys(painted).concat(Object.keys(state.cells)).forEach(drawCell);
  }

  function drawGrid() {
    gridLayer.clearLayers();
    if (map.getZoom() < MIN_PAINT_ZOOM) return;
    var view = map.getBounds();
    var min = cellAt(view.getSouth(), view.getWest());
    var max = cellAt(view.getNorth(), view.getEast());
    if ((max.row - min.row + 1) * (max.col - min.col + 1) > MAX_GRID_CELLS) return;
    for (var row = min.row; row <= max.row; row++) {
      for (var col = min.col; col <= max.col; col++) {
        var near = inRange(row, col);
        L.rectangle(cellBounds(row, col), {
          renderer: gridCanvas,
          interactive: false,
          color: "#1d2733",
          weight: 1,
          opacity: near ? 0.5 : 0.16,
          fillColor: "#ffffff",
          fillOpacity: near ? 0.35 : 0,
        }).addTo(gridLayer);
      }
    }
  }

  map.on("moveend", drawGrid);

  /* ---------- You are here ---------- */

  var rangeCircle = L.circle(state.gps, {
    pane: "demoRange",
    interactive: false,
    radius: PAINT_RADIUS_M,
    color: "#1a73e8",
    weight: 2,
    dashArray: "6 6",
    fill: false,
  }).addTo(map);

  var gpsMarker = L.marker(state.gps, {
    icon: L.divIcon({ className: "demo-gps", iconSize: [24, 24] }),
    draggable: true,
    autoPan: true,
    zIndexOffset: 1000,
    title: "You are here (simulated). Drag to move.",
  }).addTo(map);

  function setGps(position, isReal) {
    state.gps = { lat: position.lat, lng: position.lng };
    if (!isReal) savedGps = state.gps;
    gpsMarker.setLatLng(state.gps);
    rangeCircle.setLatLng(state.gps);
    drawGrid();
    save();
  }

  function centerOnMe() {
    map.setView(state.gps, Math.max(map.getZoom(), 16), { animate: !reducedMotion.matches });
  }

  gpsMarker.on("drag", function () {
    rangeCircle.setLatLng(gpsMarker.getLatLng());
  });
  gpsMarker.on("dragend", function () {
    setGps(gpsMarker.getLatLng().wrap());
  });
  gpsMarker.on("click", function () {
    paintHere(erasing);
  });

  var gpsEl = gpsMarker.getElement();
  gpsEl.setAttribute(
    "aria-label",
    "You are here (simulated). Arrow keys move you one cell, Enter paints this cell.",
  );
  gpsEl.addEventListener("keydown", function (event) {
    var step = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] }[
      event.key
    ];
    if (step) {
      setGps({ lat: state.gps.lat + step[0] * CELL, lng: state.gps.lng + step[1] * CELL });
      if (!map.getBounds().contains(state.gps)) map.panTo(state.gps, { animate: false });
    } else if (event.key === "Enter" || event.key === " ") {
      paintHere(erasing);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  });

  function setMoving(on) {
    moving = on;
    byId("demo-move").setAttribute("aria-pressed", String(on));
    document.body.classList.toggle("demo-moving", on);
    if (on) say("Click the map where you want to stand");
  }

  function moveToRealPosition(position) {
    setGps({ lat: position.coords.latitude, lng: position.coords.longitude }, true);
    centerOnMe();
    say("Moved to your real location");
  }

  byId("demo-move").addEventListener("click", function () {
    setMoving(!moving);
  });
  byId("demo-center").addEventListener("click", centerOnMe);
  byId("demo-real").addEventListener("click", function () {
    if (!navigator.geolocation) {
      say("This browser doesn't support location");
      return;
    }
    say("Finding your location…");
    navigator.geolocation.getCurrentPosition(
      moveToRealPosition,
      function () {
        say("Couldn't get your location. You can still drag the blue dot.");
      },
      { timeout: 10000 },
    );
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && moving) setMoving(false);
  });

  // The source's getLocation() refers to these two globals but never defines them.
  window.showPosition = moveToRealPosition;
  window.x = {
    set innerHTML(message) {
      say(message);
    },
  };

  /* ---------- Painting ---------- */

  function setCell(row, col, color, by) {
    var id = cellId(row, col);
    if (color) state.cells[id] = { color: color, by: by };
    else delete state.cells[id];
    drawCell(id);
    save();
    renderCounts();
  }

  // Returns true if the cell changed.
  function paintCellAt(lat, lng, color) {
    var cell = cellAt(lat, lng);
    if (!inRange(cell.row, cell.col)) {
      say("Too far away — move closer to paint here");
      return false;
    }
    var current = state.cells[cellId(cell.row, cell.col)];
    if (color ? current && current.color === color && current.by === ME : !current) return false;
    setCell(cell.row, cell.col, color, ME);
    addToFeed(ME, color ? "painted a cell" : "erased a cell", color);
    return true;
  }

  function paintHere(erase) {
    var color = erase ? null : state.color;
    if (paintCellAt(state.gps.lat, state.gps.lng, color)) {
      say(erase ? "Erased the cell you're standing on" : "Painted the cell you're standing on");
    } else {
      say(erase ? "There's nothing to erase here" : "You already painted this cell");
    }
  }

  map.doubleClickZoom.disable(); // quick taps on neighboring cells should paint, not zoom
  map.on("click", function (event) {
    var point = event.latlng.wrap();
    if (moving) {
      setGps(point);
      setMoving(false);
      say("You moved. Cells inside the circle can be painted.");
    } else if (map.getZoom() < MIN_PAINT_ZOOM) {
      say("Zoom in to paint");
    } else {
      paintCellAt(point.lat, point.lng, erasing ? null : state.color);
    }
  });

  if (window.matchMedia("(hover: hover)").matches) {
    var hover = L.rectangle(cellBounds(0, 0), {
      pane: "demoRange",
      interactive: false,
      weight: 2,
      color: "#1d2733",
      fillOpacity: 0.5,
    });
    map.on("mousemove", function (event) {
      var cell = cellAt(event.latlng.lat, event.latlng.lng);
      if (moving || map.getZoom() < MIN_PAINT_ZOOM || !inRange(cell.row, cell.col)) {
        hover.remove();
        return;
      }
      hover.setBounds(cellBounds(cell.row, cell.col));
      hover.setStyle({ fillColor: erasing ? "#ffffff" : state.color });
      hover.addTo(map);
    });
    map.on("mouseout", function () {
      hover.remove();
    });
  }

  // The source button says onclick="addSquare", which names the function without calling it.
  window.addSquare = function () {
    paintHere(false);
  };
  document.querySelector('button[onclick="addSquare"]').addEventListener("click", window.addSquare);

  /* ---------- Palette ---------- */

  var swatches = byId("demo-swatches");

  function renderPalette() {
    swatches.querySelectorAll("button").forEach(function (button) {
      var selected = erasing ? !button.dataset.color : button.dataset.color === state.color;
      button.setAttribute("aria-pressed", String(selected));
    });
  }

  function addSwatch(name, color) {
    var button = document.createElement("button");
    button.type = "button";
    if (color) {
      button.dataset.color = color;
      button.style.background = color;
      button.title = name;
      button.setAttribute("aria-label", name);
    } else {
      button.className = "demo-eraser";
      button.textContent = name;
    }
    button.addEventListener("click", function () {
      erasing = !color;
      if (color) state.color = color;
      renderPalette();
      save();
    });
    swatches.appendChild(button);
  }

  PALETTE.forEach(function (entry) {
    addSwatch(entry[0], entry[1]);
  });
  addSwatch("Eraser", null);

  /* ---------- Activity ---------- */

  var feed = byId("demo-feed");

  function addToFeed(who, what, color) {
    var item = document.createElement("li");
    var chip = document.createElement("i");
    chip.style.background = color || "#ffffff";
    item.append(chip, who + " " + what);
    feed.prepend(item);
    while (feed.children.length > 4) feed.lastElementChild.remove();
  }

  function renderCounts() {
    var ids = Object.keys(state.cells);
    var mine = ids.filter(function (id) {
      return state.cells[id].by === ME;
    }).length;
    byId("demo-counts").textContent = ids.length + " cells painted, " + mine + " by you";
  }

  /* ---------- Simulated painters ---------- */

  var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  var simTimer;

  function simulatePainter() {
    var empty = [];
    var theirs = [];
    eachArtCell(HEART, function (row, col) {
      var cell = state.cells[cellId(row, col)];
      if (!cell) empty.push([row, col]);
      else if (cell.by !== ME) theirs.push([row, col, cell.color]);
    });
    var target = pick(empty.length ? empty : theirs);
    if (!target) return; // the visitor painted the whole heart; leave it alone
    var color = empty.length ? pick(HEART_COLORS) : HEART_COLORS[target[2] === HEART_COLORS[0] ? 1 : 0];
    var who = pick(PAINTERS);
    setCell(target[0], target[1], color, who);
    addToFeed(who, empty.length ? "painted a cell" : "repainted a cell", color);
  }

  function scheduleSimulation() {
    clearTimeout(simTimer);
    if (document.hidden || reducedMotion.matches) return;
    simTimer = setTimeout(
      function () {
        simulatePainter();
        scheduleSimulation();
      },
      6000 + Math.random() * 6000,
    );
  }

  document.addEventListener("visibilitychange", scheduleSimulation);
  reducedMotion.addEventListener("change", scheduleSimulation);

  /* ---------- Reset and start ---------- */

  function showStart() {
    var nearArt = haversine(state.gps, ART_CENTER) < 1500;
    var size = map.getSize();
    var zoom = size.x >= 900 && size.y >= 600 ? 16 : 15;
    map.setView(nearArt ? ART_CENTER : state.gps, zoom, { animate: false });
  }

  byId("demo-reset").addEventListener("click", function () {
    if (!window.confirm("Reset the demo? This removes everything you painted.")) return;
    state = seedState();
    erasing = false;
    setMoving(false);
    feed.replaceChildren();
    addToFeed("Maya", "started a heart", HEART_COLORS[0]);
    setGps(state.gps);
    drawAllCells();
    renderPalette();
    renderCounts();
    showStart();
    say("Demo reset");
  });

  new ResizeObserver(function () {
    map.invalidateSize({ pan: false });
  }).observe(map.getContainer());

  map.invalidateSize({ pan: false });
  drawAllCells();
  renderPalette();
  renderCounts();
  addToFeed("Maya", "started a heart", HEART_COLORS[0]);
  showStart();
  drawGrid();
  scheduleSimulation();

  // For checking the demo from the console.
  window.__placeBrushDemo = {
    paintCellAt: function (lat, lng) {
      return paintCellAt(lat, lng, erasing ? null : state.color);
    },
    getState: function () {
      return JSON.parse(JSON.stringify(state));
    },
    simulatePainter: simulatePainter,
  };
})();
