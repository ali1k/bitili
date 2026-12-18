(function () {
  'use strict';

  var canvas = document.getElementById('graph-space');
  if (!canvas || !canvas.getContext) return;

  var ctx = canvas.getContext('2d');
  var root = document.documentElement;
  var header = document.querySelector('.site-header');
  var hero = document.querySelector('.hero');
  var heroCopy = document.querySelector('.hero-copy');
  var actions = document.querySelector('.hero .actions');
  var query = document.getElementById('query');
  var queryText = document.getElementById('query-text');
  var answer = document.getElementById('query-answer');
  var answerValue = answer && answer.querySelector('.answer-value');
  var answerTrace = answer && answer.querySelector('.answer-trace');
  var chips = Array.prototype.slice.call(document.querySelectorAll('.chip'));
  var motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  var ICE = '232,236,255';
  var SIGNAL = '124,140,255';
  var AMBER = '242,169,0';
  var VOID = '7,11,31';
  var DISPLAY_FONT = "'Geist', system-ui, sans-serif";
  var MONO_FONT = "'Geist Mono', ui-monospace, monospace";

  // Camera travel per pixel scrolled, and the depth of the hero cluster.
  var SPEED = 0.9;
  var DEMO_Z = 900;
  // Phones scroll past the cluster to read it, so it zooms more slowly there.
  function demoSpeed() {
    return compact ? 0.2 : 0.55;
  }

  // Vocabulary of the News Intelligence graph (bitili-platform NewsIntelligence profile).
  var TERMS = [
    'Story', 'Article', 'Source', 'Claim', 'Evidence span', 'Event', 'Concept',
    'Paper', 'Learning resource', 'Extraction run', 'Hype signal', 'Evidence status',
    'Relevance domain', 'Data foundations', 'Knowledge & semantics', 'Analytics & metrics',
    'Context & retrieval', 'Models & agents', 'Human-AI interaction', 'Ontology',
    'GraphRAG', 'Agent memory', 'Podcast', 'Perspective', 'Organization', 'Person',
    'Model', 'Policy', 'Technology', 'Taxonomy', 'Knowledge graph', 'Semantic layer'
  ];
  var PREDICATES = [
    'PUBLISHED', 'COVERS', 'ASSERTS', 'SUPPORTS', 'CONTRADICTS', 'ABOUT', 'INVOLVES',
    'BROADER', 'RELATED', 'UPDATES', 'DEVELOPS_FROM', 'PRECEDES', 'TEACHES',
    'skos:broader', 'prov:wasDerivedFrom', 'dct:subject'
  ];

  // A vendor-neutral story, modelled the way the News Intelligence graph stores it.
  var NODES = {
    source: { label: 'Industry newsletter', type: 'Source' },
    article: { label: 'Feature article', type: 'Article' },
    claim: { label: 'Shared definitions cut agent errors', short: 'Fewer agent errors', type: 'Claim' },
    evidence: { label: 'Quoted benchmark', type: 'Evidence span' },
    story: { label: 'Semantic layers move into AI agents', short: 'Agents get semantics', type: 'Story' },
    entity: { label: 'Research consortium', short: 'Consortium', type: 'Organization' },
    concept: { label: 'Semantic layer', type: 'Concept' },
    domain: { label: 'Knowledge & semantics', type: 'Relevance domain' }
  };

  // Two arrangements of the same graph: wide for desktop, tall for phones.
  var LAYOUTS = {
    wide: {
      width: 610,
      height: 330,
      pos: {
        source: [-270, -160, -60], article: [20, -165, 30], claim: [290, -150, 90],
        entity: [-310, 10, 20], story: [10, 5, -20], evidence: [310, 25, 60],
        concept: [-140, 170, -40], domain: [200, 170, 40]
      }
    },
    tall: {
      width: 176,
      height: 400,
      pos: {
        evidence: [-88, -195, -40], claim: [88, -195, 30],
        source: [-88, -65, 10], article: [88, -65, -20],
        entity: [-88, 65, -30], story: [88, 65, 30],
        concept: [-88, 195, 50], domain: [88, 195, 20]
      }
    }
  };

  var EDGES = [
    { id: 'published', from: 'source', to: 'article', label: 'PUBLISHED' },
    { id: 'covers', from: 'article', to: 'story', label: 'COVERS' },
    { id: 'asserts', from: 'article', to: 'claim', label: 'ASSERTS' },
    { id: 'supports', from: 'evidence', to: 'claim', label: 'SUPPORTS' },
    { id: 'involves', from: 'story', to: 'entity', label: 'INVOLVES' },
    { id: 'about', from: 'story', to: 'concept', label: 'ABOUT' },
    { id: 'broader', from: 'concept', to: 'domain', label: 'BROADER' },
    { id: 'reported', from: 'source', to: 'story', label: 'REPORTED', inferred: true },
    { id: 'inDomain', from: 'story', to: 'domain', label: 'IN_DOMAIN', inferred: true }
  ];

  var QUESTIONS = [
    {
      text: 'Which sources reported the semantic layer story?',
      path: ['published', 'covers', 'reported'],
      answer: 'One industry newsletter',
      trace: 'inferred from PUBLISHED → COVERS',
      target: 'source'
    },
    {
      text: "What evidence backs the story's main claim?",
      path: ['covers', 'asserts', 'supports'],
      reversed: ['covers', 'supports'],
      answer: 'One quoted benchmark',
      trace: 'EvidenceSpan SUPPORTS Claim · status: single source reported',
      target: 'evidence'
    },
    {
      text: 'Which stack layer is this story about?',
      path: ['about', 'broader', 'inDomain'],
      answer: 'Knowledge & semantics',
      trace: 'inferred from ABOUT → BROADER via Semantic layer',
      target: 'domain'
    }
  ];

  var edgeById = {};
  EDGES.forEach(function (edge) { edgeById[edge.id] = edge; });

  var width = 0;
  var height = 0;
  var dpr = 1;
  var compact = false;
  var layout = LAYOUTS.wide;
  var anchor = { x: 0, y: 0, scale: 1 };
  var heroHeight = 1;
  var maxScroll = 1;
  var scrollY = 0;
  var camZ = 0;
  var mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  var field = { nodes: [], edges: [] };
  var pulses = [];
  // Screen-space bounds of the hero cluster; ambient drawing is muted inside it.
  var clusterBox = null;
  var running = false;
  var reduced = motionQuery.matches;

  var demo = {
    index: 0,
    phase: 'idle',
    start: 0,
    autoplay: true,
    progress: {},
    typed: -1
  };

  function clamp(value, min, max) {
    return value < min ? min : value > max ? max : value;
  }

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function ease(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  // Ambient graph: a field of concepts the camera flies through on scroll.
  function buildField() {
    var count = compact ? 45 : 90;
    var depth = maxScroll * SPEED + 2600;
    var spreadX = compact ? 900 : 1700;
    var spreadY = compact ? 1100 : 950;
    var nodes = [];
    for (var i = 0; i < count; i++) {
      nodes.push({
        x: rand(-spreadX, spreadX),
        y: rand(-spreadY, spreadY),
        z: rand(compact ? 900 : 1100, depth),
        r: rand(1.2, 2.6),
        label: Math.random() < 0.25 ? TERMS[Math.floor(Math.random() * TERMS.length)] : null
      });
    }
    var edges = [];
    for (var a = 0; a < nodes.length; a++) {
      var nearest = [];
      for (var b = 0; b < nodes.length; b++) {
        if (a === b) continue;
        var dx = nodes[a].x - nodes[b].x;
        var dy = nodes[a].y - nodes[b].y;
        var dz = (nodes[a].z - nodes[b].z) * 0.6;
        nearest.push({ index: b, dist: dx * dx + dy * dy + dz * dz });
      }
      nearest.sort(function (p, q) { return p.dist - q.dist; });
      for (var k = 0; k < 2; k++) {
        var other = nearest[k].index;
        if (other < a && k === 0) continue;
        edges.push({
          a: a,
          b: other,
          inferred: Math.random() < 0.08,
          label: Math.random() < 0.12 ? PREDICATES[Math.floor(Math.random() * PREDICATES.length)] : null
        });
      }
    }
    field = { nodes: nodes, edges: edges };
  }

  function measure() {
    var rect = canvas.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    dpr = Math.min(window.devicePixelRatio || 1, compact ? 1.5 : 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    var wasCompact = compact;
    compact = window.innerWidth < 900;
    layout = compact ? LAYOUTS.tall : LAYOUTS.wide;

    scrollY = window.scrollY;
    maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    heroHeight = hero ? hero.offsetHeight : window.innerHeight;

    // Anchor the question cluster to the free space in the hero, in page coordinates.
    if (query && heroCopy) {
      var q = query.getBoundingClientRect();
      var top;
      var left;
      var right;
      var bottom = q.top + scrollY - 24;
      if (compact) {
        top = (actions ? actions.getBoundingClientRect().bottom : heroCopy.getBoundingClientRect().bottom) + scrollY + 40;
        left = 16;
        right = width - 16;
      } else {
        top = (header ? header.offsetHeight : 72) + 36;
        left = heroCopy.getBoundingClientRect().right + 24;
        right = width - 16;
      }
      var padW = compact ? 190 : 200;
      var padH = compact ? 50 : 70;
      anchor.x = (left + right) / 2;
      anchor.y = (top + bottom) / 2;
      anchor.scale = clamp(Math.min((right - left) / (layout.width + padW), (bottom - top) / (layout.height + padH)), 0.55, 1.15);
    }

    if (!field.nodes.length || wasCompact !== compact) buildField();
  }

  // Ambient projection: perspective toward a vanishing point that drifts with the pointer.
  function project(x, y, z, cx, cy, focal) {
    var dz = z - camZ;
    if (dz < 40) return null;
    var s = focal / dz;
    return { x: cx + (x - mouse.x * 90) * s, y: cy + (y - mouse.y * 60) * s, s: s, dz: dz };
  }

  function muted(x, y) {
    var box = clusterBox;
    return box && x > box.left && x < box.right && y > box.top && y < box.bottom ? 0.12 : 1;
  }

  function drawField(time) {
    var focal = Math.min(width, height) * (compact ? 1.1 : 0.95);
    var heroFade = clamp(1 - scrollY / heroHeight, 0, 1);
    var cx = width * (compact ? 0.5 : 0.5 + 0.12 * heroFade);
    var cy = height * 0.46;
    var dim = 0.5 + 0.5 * heroFade;
    var far = 2600;
    var nodes = field.nodes;
    var projected = new Array(nodes.length);

    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var p = project(n.x, n.y, n.z, cx, cy, focal);
      if (p) {
        var fadeFar = clamp((far - p.dz) / 900, 0, 1);
        var fadeNear = clamp((p.dz - 40) / 260, 0, 1);
        p.alpha = fadeFar * fadeNear * dim;
      }
      projected[i] = p;
    }

    ctx.lineWidth = 1;
    for (var e = 0; e < field.edges.length; e++) {
      var edge = field.edges[e];
      var pa = projected[edge.a];
      var pb = projected[edge.b];
      if (!pa || !pb) continue;
      var alpha = Math.min(pa.alpha, pb.alpha) * muted((pa.x + pb.x) / 2, (pa.y + pb.y) / 2);
      if (alpha < 0.02) continue;
      if (edge.inferred) {
        ctx.setLineDash([4, 5]);
        ctx.strokeStyle = 'rgba(' + AMBER + ',' + (alpha * 0.45).toFixed(3) + ')';
      } else {
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(' + SIGNAL + ',' + (alpha * 0.3).toFixed(3) + ')';
      }
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();

      var scale = (pa.s + pb.s) / 2;
      if (edge.label && scale > 0.75 && alpha > 0.15) {
        ctx.font = '400 ' + Math.min(13, 9 * scale).toFixed(1) + 'px ' + MONO_FONT;
        ctx.fillStyle = 'rgba(' + SIGNAL + ',' + (alpha * 0.55).toFixed(3) + ')';
        ctx.textAlign = 'center';
        ctx.fillText(edge.label, (pa.x + pb.x) / 2, (pa.y + pb.y) / 2 - 4);
      }
    }
    ctx.setLineDash([]);

    // Pulses travel along edges like facts being propagated.
    if (!reduced) {
      if (pulses.length < (compact ? 2 : 3) && Math.random() < 0.03) {
        pulses.push({ edge: Math.floor(Math.random() * field.edges.length), start: time, duration: rand(1400, 2600) });
      }
      pulses = pulses.filter(function (pulse) {
        var t = (time - pulse.start) / pulse.duration;
        if (t >= 1) return false;
        var edge = field.edges[pulse.edge];
        var pa = projected[edge.a];
        var pb = projected[edge.b];
        if (!pa || !pb) return true;
        var x = pa.x + (pb.x - pa.x) * t;
        var y = pa.y + (pb.y - pa.y) * t;
        var alpha = Math.min(pa.alpha, pb.alpha) * Math.sin(t * Math.PI) * muted(x, y);
        var color = edge.inferred ? AMBER : ICE;
        var glow = ctx.createRadialGradient(x, y, 0, x, y, 10);
        glow.addColorStop(0, 'rgba(' + color + ',' + (alpha * 0.9).toFixed(3) + ')');
        glow.addColorStop(1, 'rgba(' + color + ',0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y, 10, 0, Math.PI * 2);
        ctx.fill();
        return true;
      });
    }

    for (var j = 0; j < nodes.length; j++) {
      var q = projected[j];
      if (!q) continue;
      q.alpha *= muted(q.x, q.y);
      if (q.alpha < 0.02) continue;
      var radius = Math.max(0.8, nodes[j].r * q.s);
      ctx.fillStyle = 'rgba(' + ICE + ',' + (q.alpha * 0.85).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(q.x, q.y, radius, 0, Math.PI * 2);
      ctx.fill();

      if (nodes[j].label && q.s > 0.42) {
        // Labels fade in with proximity, then out again before they grow distracting.
        var labelAlpha = q.alpha * clamp((q.s - 0.42) * 2.2, 0, 0.7) * clamp((2 - q.s) / 0.8, 0, 1);
        ctx.font = '500 ' + clamp(10 * q.s, 9, 13).toFixed(1) + 'px ' + DISPLAY_FONT;
        ctx.fillStyle = 'rgba(' + ICE + ',' + labelAlpha.toFixed(3) + ')';
        ctx.textAlign = 'left';
        ctx.fillText(nodes[j].label, q.x + radius + 5, q.y + 4);
      }
    }
  }

  // Hero cluster: anchored to the page, flying past as the camera moves forward.
  function demoPoint(id) {
    var pos = layout.pos[id];
    var dz = DEMO_Z + pos[2] - camZ * demoSpeed();
    if (dz < 120) return null;
    var s = anchor.scale * DEMO_Z / dz;
    return {
      x: anchor.x + pos[0] * s - mouse.x * pos[2] * 0.12,
      y: anchor.y - scrollY + pos[1] * s - mouse.y * pos[2] * 0.08,
      s: s
    };
  }

  function labelFor(node) {
    return compact && node.short ? node.short : node.label;
  }

  function pillSize(node, fontSize) {
    ctx.font = '500 ' + fontSize + 'px ' + DISPLAY_FONT;
    var w = ctx.measureText(labelFor(node)).width + fontSize * 1.8;
    return { w: w, h: fontSize * 2.3 };
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function clipToBox(from, to, box) {
    var dx = to.x - from.x;
    var dy = to.y - from.y;
    var tx = dx ? (box.w / 2 + 4) / Math.abs(dx) : Infinity;
    var ty = dy ? (box.h / 2 + 4) / Math.abs(dy) : Infinity;
    var t = Math.min(tx, ty, 0.45);
    return { x: from.x + dx * t, y: from.y + dy * t };
  }

  function drawDemo() {
    var cluster = clamp(1 - (camZ * demoSpeed()) / (DEMO_Z * 0.55), 0, 1);
    clusterBox = null;
    if (cluster <= 0) return;

    var question = QUESTIONS[demo.index];
    var points = {};
    var boxes = {};
    var fontSize = compact ? 12 : 13;
    var active = {};
    var bounds = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    Object.keys(NODES).forEach(function (id) {
      var point = demoPoint(id);
      var box = pillSize(NODES[id], fontSize);
      points[id] = point;
      boxes[id] = box;
      if (!point) return;
      bounds.left = Math.min(bounds.left, point.x - box.w / 2 - 24);
      bounds.right = Math.max(bounds.right, point.x + box.w / 2 + 24);
      bounds.top = Math.min(bounds.top, point.y - box.h / 2 - 28);
      bounds.bottom = Math.max(bounds.bottom, point.y + box.h / 2 + 24);
    });
    if (cluster > 0.5) clusterBox = bounds;

    question.path.forEach(function (edgeId) {
      if ((demo.progress[edgeId] || 0) > 0) {
        active[edgeById[edgeId].from] = true;
        active[edgeById[edgeId].to] = true;
      }
    });

    EDGES.forEach(function (edge) {
      var a = points[edge.from];
      var b = points[edge.to];
      if (!a || !b) return;
      var progress = demo.progress[edge.id] || 0;
      if (edge.inferred && progress <= 0) return;

      var start = clipToBox(a, b, boxes[edge.from]);
      var end = clipToBox(b, a, boxes[edge.to]);
      var onPath = question.path.indexOf(edge.id) !== -1 && progress > 0;
      var color = edge.inferred ? AMBER : onPath ? ICE : SIGNAL;
      var baseAlpha = edge.inferred ? 0.95 : onPath ? 0.95 : 0.32;

      // Edges walked against their direction (e.g. who owns a contract) draw from the object end.
      var reverse = onPath && (question.reversed || []).indexOf(edge.id) !== -1;
      var p0 = reverse ? end : start;
      var p1 = reverse ? start : end;
      var drawn = onPath || edge.inferred ? ease(progress) : 1;

      ctx.save();
      ctx.globalAlpha = cluster;
      if (edge.inferred) ctx.setLineDash([6, 6]);
      if (onPath || edge.inferred) {
        ctx.shadowColor = 'rgba(' + color + ',0.8)';
        ctx.shadowBlur = 12;
        ctx.lineWidth = 2;
        // Faint full edge beneath the animated stroke.
        ctx.strokeStyle = 'rgba(' + SIGNAL + ',0.3)';
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();
      } else {
        ctx.lineWidth = 1.2;
      }
      ctx.strokeStyle = 'rgba(' + color + ',' + baseAlpha + ')';
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p0.x + (p1.x - p0.x) * drawn, p0.y + (p1.y - p0.y) * drawn);
      ctx.stroke();
      ctx.restore();

      // Arrowhead at the object end of the triple.
      if (drawn > 0.98 || !(onPath || edge.inferred)) {
        var angle = Math.atan2(end.y - start.y, end.x - start.x);
        ctx.save();
        ctx.globalAlpha = cluster;
        ctx.fillStyle = 'rgba(' + color + ',' + baseAlpha + ')';
        ctx.translate(end.x, end.y);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-8, -4);
        ctx.lineTo(-8, 4);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Only the predicates on the answer path are labelled, to keep the graph calm.
      var showLabel = onPath || edge.inferred;
      if (showLabel) {
        var mx = (start.x + end.x) / 2;
        var my = (start.y + end.y) / 2;
        ctx.save();
        ctx.globalAlpha = cluster * (onPath || edge.inferred ? clamp(progress * 2, 0, 1) : 1);
        ctx.font = '400 ' + (compact ? 10 : 11) + 'px ' + MONO_FONT;
        var tw = ctx.measureText(edge.label).width;
        ctx.fillStyle = 'rgba(' + VOID + ',0.85)';
        roundRect(mx - tw / 2 - 6, my - 9, tw + 12, 18, 9);
        ctx.fill();
        ctx.fillStyle = edge.inferred ? 'rgba(' + AMBER + ',1)' : onPath ? 'rgba(' + ICE + ',0.95)' : 'rgba(' + SIGNAL + ',0.75)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(edge.label, mx, my + 0.5);
        ctx.restore();
      }
    });

    var answered = demo.phase === 'answer' || demo.phase === 'hold' || demo.phase === 'static';
    Object.keys(NODES).forEach(function (id) {
      var p = points[id];
      if (!p) return;
      var node = NODES[id];
      var box = boxes[id];
      var isTarget = answered && id === question.target;
      var isActive = active[id];
      var x = p.x - box.w / 2;
      var y = p.y - box.h / 2;

      ctx.save();
      ctx.globalAlpha = cluster;
      if (isTarget) {
        ctx.shadowColor = 'rgba(' + AMBER + ',0.9)';
        ctx.shadowBlur = 24;
      }
      ctx.fillStyle = isTarget ? 'rgba(' + AMBER + ',1)' : 'rgba(' + VOID + ',0.88)';
      roundRect(x, y, box.w, box.h, box.h / 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 1;
      ctx.strokeStyle = isTarget ? 'rgba(' + AMBER + ',1)' : isActive ? 'rgba(' + ICE + ',0.9)' : 'rgba(' + SIGNAL + ',0.45)';
      ctx.stroke();

      ctx.font = '500 ' + fontSize + 'px ' + DISPLAY_FONT;
      ctx.fillStyle = isTarget ? 'rgba(' + VOID + ',1)' : 'rgba(' + ICE + ',' + (isActive ? 1 : 0.82) + ')';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelFor(node), p.x, p.y + 0.5);

      ctx.font = '400 9.5px ' + MONO_FONT;
      var typeLabel = node.type.toUpperCase();
      var typeWidth = ctx.measureText(typeLabel).width;
      ctx.fillStyle = 'rgba(' + VOID + ',0.85)';
      ctx.fillRect(p.x - typeWidth / 2 - 4, y - 16, typeWidth + 8, 13);
      ctx.fillStyle = 'rgba(' + SIGNAL + ',' + (isActive || isTarget ? 0.95 : 0.6) + ')';
      ctx.fillText(typeLabel, p.x, y - 9);
      ctx.restore();
    });
  }

  // Question playback: type → trace the path → show the answer → hold.
  function setQuestion(index, autoplay) {
    demo.index = index;
    demo.autoplay = autoplay;
    demo.progress = {};
    demo.typed = -1;
    chips.forEach(function (chip, i) {
      chip.setAttribute('aria-pressed', i === index ? 'true' : 'false');
    });
    var q = QUESTIONS[index];
    if (answerValue) answerValue.textContent = q.answer;
    if (answerTrace) answerTrace.textContent = q.trace;

    if (reduced) {
      queryText.textContent = q.text;
      q.path.forEach(function (id) { demo.progress[id] = 1; });
      demo.phase = 'static';
      answer.classList.remove('is-hidden');
      requestFrame();
      return;
    }
    queryText.textContent = '';
    answer.classList.add('is-hidden');
    demo.phase = 'typing';
    demo.start = performance.now();
  }

  function stepDemo(time) {
    if (demo.phase === 'static' || demo.phase === 'idle') return;
    var q = QUESTIONS[demo.index];
    var elapsed = time - demo.start;
    var charTime = demo.autoplay ? 38 : 22;

    if (demo.phase === 'typing') {
      var chars = Math.min(q.text.length, Math.floor(elapsed / charTime));
      if (chars !== demo.typed) {
        demo.typed = chars;
        queryText.textContent = q.text.slice(0, chars);
      }
      if (chars >= q.text.length && elapsed > q.text.length * charTime + 300) {
        demo.phase = 'tracing';
        demo.start = time;
      }
    } else if (demo.phase === 'tracing') {
      var step = demo.autoplay ? 650 : 420;
      q.path.forEach(function (id, i) {
        demo.progress[id] = clamp((elapsed - i * step) / step, 0, 1);
      });
      if (elapsed > q.path.length * step + 150) {
        demo.phase = 'answer';
        demo.start = time;
        answer.classList.remove('is-hidden');
      }
    } else if (demo.phase === 'answer') {
      var heroInView = scrollY < heroHeight * 0.6 && !document.hidden;
      if (demo.autoplay && heroInView && elapsed > 4200) {
        setQuestion((demo.index + 1) % QUESTIONS.length, true);
      }
    }
  }

  function updatePage() {
    var progress = clamp(scrollY / maxScroll, 0, 1);
    root.style.setProperty('--progress', progress.toFixed(3));
    if (header) header.classList.toggle('is-scrolled', scrollY > 24);
  }

  function render(time) {
    mouse.x += (mouse.tx - mouse.x) * 0.05;
    mouse.y += (mouse.ty - mouse.y) * 0.05;
    var targetZ = reduced ? 0 : scrollY * SPEED;
    camZ += (targetZ - camZ) * (reduced ? 1 : 0.12);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    drawField(time || 0);
    drawDemo();
  }

  function loop(time) {
    if (!running) return;
    stepDemo(time);
    render(time);
    requestAnimationFrame(loop);
  }

  var frameQueued = false;
  function requestFrame() {
    if (running || frameQueued) return;
    frameQueued = true;
    requestAnimationFrame(function (time) {
      frameQueued = false;
      render(time);
    });
  }

  function start() {
    if (running || reduced || document.hidden) return;
    running = true;
    requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
  }

  window.addEventListener('scroll', function () {
    scrollY = window.scrollY;
    updatePage();
    requestFrame();
  }, { passive: true });

  var resizeTimer;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      measure();
      updatePage();
      requestFrame();
    }, 120);
  });

  window.addEventListener('pointermove', function (event) {
    if (reduced || event.pointerType === 'touch') return;
    mouse.tx = event.clientX / window.innerWidth - 0.5;
    mouse.ty = event.clientY / window.innerHeight - 0.5;
  }, { passive: true });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stop();
    else start();
  });

  chips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      setQuestion(Number(chip.getAttribute('data-question')), false);
    });
  });

  function onMotionChange() {
    reduced = motionQuery.matches;
    if (reduced) {
      stop();
      mouse.x = mouse.y = mouse.tx = mouse.ty = 0;
      setQuestion(demo.index, false);
    } else {
      setQuestion(demo.index, true);
      start();
    }
  }
  if (motionQuery.addEventListener) motionQuery.addEventListener('change', onMotionChange);
  else if (motionQuery.addListener) motionQuery.addListener(onMotionChange);

  measure();
  updatePage();
  setQuestion(0, !reduced);
  if (reduced) requestFrame();
  else start();

  // Re-measure once web fonts and late content (news) settle the layout.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { measure(); requestFrame(); });
  }
  window.addEventListener('load', function () { measure(); requestFrame(); });
  document.addEventListener('news:rendered', function () { measure(); requestFrame(); });
})();
