/**
 * Helpers every chart's code can call. They run inside the sandbox with the code, on the same first line,
 * so that the line numbers of errors stay those of the chart. No `//` comments in the source below.
 */
const SOURCE = String.raw`
function h(tag, attrs) {
  var children = [];
  for (var i = 2; i < arguments.length; i++) children.push(arguments[i]);
  return { tag: tag, attrs: attrs || {}, children: children.flat(Infinity).filter(function (c) { return c !== null && c !== undefined && c !== false; }) };
}
function color(i) { return "var(--c" + (i % 8 + 1) + ")"; }
function fmt(value, currency, digits) {
  var n = Math.abs(Number(value) || 0).toFixed(digits || 0).split(".");
  var text = (value < 0 && Number(n.join(".")) ? "−" : "") + n[0].replace(/\B(?=(\d{3})+$)/g, " ") + (n[1] ? "," + n[1] : "");
  return currency ? text + " " + currency : text;
}
var LOCALE = "";
function short(value) {
  var a = Math.abs(value), units = LOCALE === "uk" ? [" тис.", " млн"] : LOCALE === "pl" ? [" tys.", " mln"] : ["k", "M"];
  return a >= 1e6 ? fmt(value / 1e6, "", 1) + units[1] : a >= 1e4 ? fmt(value / 1e3, "", 0) + units[0] : fmt(value);
}
function scale(d0, d1, r0, r1) { return function (v) { return d1 === d0 ? r0 : r0 + (v - d0) * (r1 - r0) / (d1 - d0); }; }
function ticks(min, max, count) {
  if (!(max > min)) max = min + 1;
  var step = Math.pow(10, Math.floor(Math.log10((max - min) / (count || 4))));
  var ratio = (max - min) / (count || 4) / step;
  step *= ratio >= 5 ? 10 : ratio >= 2 ? 5 : ratio >= 1 ? 2 : 1;
  var out = [];
  for (var v = Math.floor(min / step) * step; v < max + step * 0.999; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}
function axes(o, values, draw) {
  var width = o.width || 640, height = o.height || 260, left = 46, bottom = 22, top = 8;
  var t = ticks(Math.min(0, Math.min.apply(null, values.concat(0))), Math.max.apply(null, values.concat(0)));
  var y = scale(t[0], t[t.length - 1], height - bottom, top);
  var labels = o.labels || [], step = (width - left) / Math.max(1, labels.length);
  var every = Math.max(1, Math.ceil(labels.length / Math.max(1, Math.floor((width - left) / 56))));
  return h("svg", { width: width, height: height, viewBox: "0 0 " + width + " " + height },
    t.map(function (v) {
      return [h("line", { x1: left, x2: width, y1: y(v), y2: y(v), stroke: "var(--grid)" }),
        h("text", { x: left - 6, y: y(v) + 3, "text-anchor": "end", "font-size": 11, fill: "var(--muted)" }, short(v))];
    }),
    labels.map(function (label, i) {
      return i % every ? null : h("text", { x: left + step * (i + 0.5), y: height - 6, "text-anchor": "middle", "font-size": 11, fill: "var(--muted)" }, String(label));
    }),
    draw({ left: left, step: step, y: y, width: width, height: height }));
}
/** {labels, series: [{name, values, color?}], width, height} */
function barChart(o) {
  var all = o.series.reduce(function (a, s) { return a.concat(s.values); }, []);
  return axes(o, all, function (g) {
    var slot = Math.max(1, g.step * 0.7 / o.series.length), w = Math.min(28, Math.max(1, slot - 2)), inset = (g.step - slot * o.series.length) / 2;
    return o.series.map(function (s, k) {
      return s.values.map(function (v, i) {
        var x = g.left + g.step * i + inset + slot * k + (slot - w) / 2, zero = g.y(0), end = g.y(v || 0);
        var down = end > zero ? -1 : 1, r = Math.min(5, w / 2, Math.abs(zero - end));
        return h("path", { d: "M" + x + " " + zero + "V" + (end + down * r) + "Q" + x + " " + end + " " + (x + r) + " " + end + "H" + (x + w - r) +
            "Q" + (x + w) + " " + end + " " + (x + w) + " " + (end + down * r) + "V" + zero + "Z", fill: s.color || color(k) },
          h("title", null, (s.name ? s.name + ", " : "") + o.labels[i] + ": " + fmt(v || 0, o.currency)));
      });
    });
  });
}
/** {labels, series: [{name, values, color?}], width, height} */
function lineChart(o) {
  var all = o.series.reduce(function (a, s) { return a.concat(s.values); }, []);
  return axes(o, all, function (g) {
    var x = function (i) { return g.left + g.step * (i + 0.5); };
    return o.series.map(function (s, k) {
      var c = s.color || color(k);
      return [h("polyline", { points: s.values.map(function (v, i) { return x(i) + "," + g.y(v || 0); }).join(" "), fill: "none", stroke: c, "stroke-width": 2 }),
        s.values.map(function (v, i) {
          return h("circle", { cx: x(i), cy: g.y(v || 0), r: 3, fill: c }, h("title", null, (s.name ? s.name + ", " : "") + o.labels[i] + ": " + fmt(v || 0, o.currency)));
        })];
    });
  });
}
/** {items: [{name, value, color?}], width, currency} */
function donutChart(o) {
  var width = o.width || 360, size = Math.min(200, width), r = size / 2 - 14, c = 2 * Math.PI * r;
  var items = o.items.filter(function (i) { return i.value > 0; });
  var total = items.reduce(function (a, i) { return a + i.value; }, 0) || 1, done = 0;
  var side = width >= 380, height = side ? Math.max(size, items.length * 20 + 8) : size + items.length * 20 + 8;
  return h("svg", { width: width, height: height, viewBox: "0 0 " + width + " " + height },
    items.map(function (item, k) {
      var part = item.value / total, arc = h("circle", { cx: size / 2, cy: size / 2, r: r, fill: "none", stroke: item.color || color(k), "stroke-width": 24,
        "stroke-dasharray": part * c + " " + c, "stroke-dashoffset": -done * c, transform: "rotate(-90 " + size / 2 + " " + size / 2 + ")" },
        h("title", null, item.name + ": " + fmt(item.value, o.currency)));
      done += part;
      return arc;
    }),
    h("text", { x: size / 2, y: size / 2 + 5, "text-anchor": "middle", "font-size": 15, "font-weight": 600 }, short(total)),
    items.map(function (item, k) {
      var x = side ? size + 20 : 4, y = (side ? 8 : size + 8) + k * 20;
      return [h("rect", { x: x, y: y, width: 10, height: 10, rx: 3, fill: item.color || color(k) }),
        h("text", { x: x + 16, y: y + 9, "font-size": 12 }, String(item.name).slice(0, 28)),
        h("text", { x: width - 4, y: y + 9, "text-anchor": "end", "font-size": 12, fill: "var(--muted)" }, fmt(item.value, o.currency))];
    }));
}
`;

const NAMES = "h color fmt short scale ticks barChart lineChart donutChart";

/**
 * One line, put in front of the chart's first line. The helpers live in a closure and are copied to the
 * global object, so a chart may declare the same names for itself without an error or breaking them.
 */
export const PRELUDE =
  `;(function(){${SOURCE.replace(/\n\s*/g, " ")}${NAMES.split(" ")
    .map((name) => `globalThis.${name}=${name};`)
    .join("")}globalThis.__chart=function(input){LOCALE=input.view.locale;return render(input.data,input.view)};})();`;

/** What an assistant is told about writing a chart. */
export const CHART_GUIDE =
  "code defines `function render(data, view)` in plain JavaScript (no imports, DOM, network or timers) and returns one element. " +
  "data = {results: [{columns, rows: [{column: value}]}] (one per query), currency, period: {from, to}}; view = {width, locale} (px; draw to width). " +
  "Elements: h(tag, attrs, ...children) with SVG shapes and text, or div/span/p/table/ul; no links, images, scripts or event handlers. " +
  "Helpers: barChart/lineChart({labels, series: [{name, values}], width, height, currency}), donutChart({items: [{name, value}], width, currency}), " +
  "fmt(number, currency, decimals), short(number), scale(d0, d1, r0, r1), ticks(min, max, count), color(i). Colours: var(--c1)…var(--c8), --fg, --muted, --grid, --good, --bad. " +
  "Handle empty results. Queries are SQL over the tables of describe_data.";
