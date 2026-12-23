import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const source = readFileSync(new URL('../site/js/chat-settings-board-v7.js', import.meta.url), 'utf8');
const start = source.indexOf('    function ensureLiveBubble()');
const end = source.indexOf('    Promise.resolve().then(function () {', start);
assert.ok(start >= 0 && end > start, 'stream rendering functions must exist');

function harness() {
  const frames = new Map();
  let id = 0, writes = 0, bubbles = 0;
  const body = { value: '', get textContent() { return this.value; }, set textContent(v) { this.value = v; writes++; } };
  const context = vm.createContext({
    window: { requestAnimationFrame(fn) { frames.set(++id, fn); return id; }, cancelAnimationFrame(n) { frames.delete(n); } },
    onBoard: false, opts: {}, typing: null, liveMsg: null, liveBody: null, liveFrame: null, pendingReply: '',
    sanitizeTutorText: x => x, scrollMsgs() {},
    addMsg() { bubbles++; return { querySelector() { return body; } }; }
  });
  vm.runInContext(source.slice(start, end), context);
  return { context, body, frames, writes: () => writes, bubbles: () => bubbles,
    flush() { const queued = [...frames.values()]; frames.clear(); queued.forEach(fn => fn()); } };
}

test('coalesces snapshots and skips duplicate text writes', () => {
  const h = harness();
  h.context.paintLiveReply('a'); h.context.paintLiveReply('ab');
  assert.equal(h.frames.size, 1); assert.equal(h.bubbles(), 0);
  h.flush(); assert.equal(h.body.textContent, 'ab'); assert.equal(h.bubbles(), 1);
  const writes = h.writes(); h.context.paintLiveReply('ab'); h.flush();
  assert.equal(h.writes(), writes);
});

test('empty snapshots do not create a bubble', () => {
  const h = harness(); h.context.paintLiveReply(''); h.flush(); assert.equal(h.bubbles(), 0);
});

test('final snapshot cancels queued stale text', () => {
  const h = harness(); h.context.paintLiveReply('partial');
  h.context.paintLiveReply('final', true); h.flush();
  assert.equal(h.body.textContent, 'final'); assert.equal(h.frames.size, 0);
});

test('aborted and board requests do not render chat bubbles', () => {
  const h = harness(); h.context.paintLiveReply('partial'); h.context.opts.signal = { aborted: true }; h.flush();
  assert.equal(h.bubbles(), 0);
  h.context.opts = {}; h.context.onBoard = true; h.context.paintLiveReply('board'); h.flush();
  assert.equal(h.bubbles(), 0);
});
