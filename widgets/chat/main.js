// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Coin-Op's theme (palette, plates, CRT) and its pixel sprites, shared by every widget.
var CO = (function () {
  var root = document.documentElement;
  var PAL = {
    arcade: ['#35E4FF', '#FF4FA3', '#6CFF6C'],
    sunset: ['#FF7A3D', '#FF3D7F', '#8AFFC1'],
    ice: ['#7DF9FF', '#B7A4FF', '#5AFFB0'],
    amber: ['#FFB000', '#FF6A00', '#FFF1A8']
  };
  var colours = { c1: PAL.arcade[0], c2: '#FFD93B', c3: PAL.arcade[1], c4: PAL.arcade[2] };
  function num(v, d) { v = +v; return isFinite(v) && v === v ? v : d; }
  function theme(f) {
    var q = PAL[f.palette] || PAL.arcade, c2 = f.accent || '#FFD93B';
    var op = num(f.plateOpacity, 92) / 100, cv = num(f.crtCurve, 50) / 100;
    var plate = (f.scanlines !== false ? 'repeating-linear-gradient(0deg,rgba(255,255,255,.05) 0 2px,rgba(255,255,255,0) 2px 4px),' : '') +
      'radial-gradient(ellipse at center,rgba(0,0,0,0) 55%,rgba(0,0,0,' + (cv * 0.6) + ') 100%),linear-gradient(rgba(8,8,20,' + op + '),rgba(8,8,20,' + op + '))';
    colours = { c1: q[0], c2: c2, c3: q[1], c4: q[2] };
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--c1', q[0]); set('--c2', c2); set('--c3', q[1]); set('--c4', q[2]);
    set('--plate', plate);
    set('--px', num(f.pixelScale, 4) + 'px');
    set('--fs', String(num(f.textSize, 100) / 100));
    set('--g', String(num(f.glow, 6)));
  }
  Kit.onFields(theme);

  // 8×8 sprites: [main shape, dark detail]
  var S = {
    coin: ['M2 0h4v1h-4z M1 1h6v1h-6z M0 2h8v4h-8z M1 6h6v1h-6z M2 7h4v1h-4z', 'M3 2h2v4h-2z'],
    smile: ['M2 0h4v1h-4z M1 1h6v1h-6z M0 2h8v4h-8z M1 6h6v1h-6z M2 7h4v1h-4z', 'M2 3h1v1h-1z M5 3h1v1h-1z M1 5h1v1h-1z M6 5h1v1h-1z M2 6h4v1h-4z'],
    heart: ['M1 1h2v1h-2z M5 1h2v1h-2z M0 2h8v3h-8z M1 5h6v1h-6z M2 6h4v1h-4z M3 7h2v1h-2z', ''],
    star: ['M3 0h2v2h-2z M0 2h8v1h-8z M1 3h6v1h-6z M2 4h4v1h-4z M1 5h6v1h-6z M1 6h2v1h-2z M5 6h2v1h-2z', ''],
    cat: ['M0 0h1v2h-1z M7 0h1v2h-1z M1 1h1v1h-1z M6 1h1v1h-1z M0 2h8v4h-8z M1 6h6v1h-6z', 'M2 3h1v1h-1z M5 3h1v1h-1z M3 5h2v1h-2z'],
    crown: ['M0 1h1v1h-1z M3 1h2v1h-2z M7 1h1v1h-1z M0 2h2v1h-2z M3 2h2v1h-2z M6 2h2v1h-2z M0 3h8v3h-8z', ''],
    shield: ['M1 1h6v4h-6z M2 5h4v1h-4z M3 6h2v1h-2z', ''],
    gem: ['M2 1h4v1h-4z M0 2h8v2h-8z M1 4h6v1h-6z M2 5h4v1h-4z M3 6h2v1h-2z', ''],
    flag: ['M1 0h1v8h-1z M2 1h5v3h-5z', ''],
    bubble: ['M0 0h8v5h-8z M1 5h2v1h-2z M1 6h1v1h-1z', ''],
    gift: ['M1 0h2v2h-2z M5 0h2v2h-2z M0 2h8v2h-8z M1 4h6v4h-6z', 'M3 2h2v6h-2z']
  };
  function sprite(name, colour, cls) {
    var s = S[name] || S.star;
    return '<svg class="sp ' + (cls || '') + '" viewBox="0 0 8 8" aria-hidden="true" style="fill:' + colour + '"><path d="' + s[0] + '"/>' +
      (s[1] ? '<path fill="#0B0B16" d="' + s[1] + '"/>' : '') + '</svg>';
  }
  // the sprite and colour for an event kind
  var KIND = { follow: ['heart', 'c1'], sub: ['star', 'c3'], paid: ['coin', 'c2'], cheer: ['gem', 'c4'], raid: ['flag', 'c1'], redeem: ['gift', 'c3'] };
  function kindSprite(k, cls) { var x = KIND[k] || KIND.follow; return sprite(x[0], colours[x[1]], cls); }
  function kindColour(k) { return colours[(KIND[k] || KIND.follow)[1]]; }
  function months(e) { var m = /(\d+)/.exec(Kit.amount(e) || ''); return m ? +m[1] : 0; }
  // money as the high-score table counts it: donations in dollars-ish, bits at 100 to the dollar
  function money(e) {
    if (!e.paid) return 0;
    if (e.paid.currency === 'CHANNEL_POINTS') return 0;
    return /bits/i.test(e.paid.currency || '') ? e.paid.amount / 100 : e.paid.amount;
  }
  function two(n) { return n < 10 ? '0' + n : String(n); }
  return { sprite: sprite, kindSprite: kindSprite, kindColour: kindColour, colours: function () { return colours; }, months: months, money: money, two: two };
})();

// Coin-Op chat: each message in a pixel frame, newest at the bottom; the frame's colour says the role.
var list = document.getElementById('list');
var BADGE = { host: ['crown', 'c3'], mod: ['shield', 'c4'], vip: ['gem', 'c2'], sub: ['star', 'c1'] };
function shown(e, f) {
  if (Kit.kind(e) !== 'message' || !e.user) return false;
  if (f.hideCommands !== false && /^\s*!/.test(e.text || '')) return false;
  var hidden = String(f.hideUsers || '').toLowerCase().split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  return hidden.indexOf(Kit.name(e).toLowerCase()) < 0 && hidden.indexOf((e.user.login || '').toLowerCase()) < 0;
}
var NAMEC = ['#FF8FD0', '#7CFFCB', 'c3', '#FFD93B', '#B7A4FF', '#8AFFC1', 'c1'];
function nameColour(n) {
  var h = 0; for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
  var c = NAMEC[h % NAMEC.length]; return /^c\d$/.test(c) ? 'var(--' + c + ')' : c;
}
function row(e, f) {
  var d = document.createElement('div');
  d.className = 'pl cm';
  d.dataset.id = e.native_id || e.id;
  d.dataset.user = e.user.id;
  var b = f.showBadges !== false ? Kit.badge(e) : '', bd = BADGE[b];
  d.style.setProperty('--b', bd ? 'var(--' + bd[1] + ')' : '#5B5B80');
  var col = f.ownColours && e.user.color ? Kit.esc(e.user.color) : nameColour(Kit.name(e));
  d.innerHTML = '<div class="h">' + (bd ? CO.sprite(bd[0], 'var(--' + bd[1] + ')', 'bg') : '') +
    '<div class="pf cn ell" style="color:' + col + '">' + Kit.esc(Kit.name(e)) + '</div>' +
    (f.showPlatform !== false && e.platform ? '<img class="pfi" alt="" src="' + Kit.icon(e.platform) + '">' : '') +
    '</div><div class="t">' + Kit.message(e, '28px') + '</div>';
  return d;
}
function add(e, animate) {
  var f = Kit.fields();
  if (!shown(e, f)) return;
  var d = row(e, f);
  if (animate) d.classList.add('new');
  list.appendChild(d);
  var max = Math.max(1, +f.maxMessages || 6);
  while (list.children.length > max) list.removeChild(list.firstChild);
  var life = +f.lifetime || 0;
  if (life > 0) setTimeout(function () { d.classList.add('gone'); setTimeout(function () { d.remove(); }, 200); }, life * 1000);
}
function remove(e) {
  var k = e.kind || {};
  Array.prototype.slice.call(list.children).forEach(function (d) {
    if ((k.native_id && d.dataset.id === k.native_id) || (k.user_id && d.dataset.user === k.user_id)) d.remove();
  });
}
lightair.on('load', function (api) {
  list.innerHTML = '';
  if (!(+Kit.fields().lifetime > 0)) (api.recents || []).forEach(function (e) { add(e, false); });
});
lightair.on('event', function (e) {
  if (Kit.kind(e) === 'deletion') remove(e);
  else add(e, true);
});
