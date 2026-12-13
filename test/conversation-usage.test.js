'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const { collectConversationUsage, conversationMessagesToMarkdown, conversationUsageHeadline, remoteUsageState } = require('../scripts/inject.js');

test('conversation usage hides the total prefix until a completed call exists', () => {
  assert.deepEqual(conversationUsageHeadline(null), { prefix: '共', message: '读取中…' });
  assert.deepEqual(conversationUsageHeadline({ calls: 0 }), { prefix: '', message: '等待会话完成' });
  assert.deepEqual(conversationUsageHeadline({ calls: 1 }), { prefix: '共', message: '' });
});

test('conversation copy preserves complete user and assistant Markdown from the message store', () => {
  const markdown = conversationMessagesToMarkdown([
    { id: 'timeline:initial', messageType: 'assistant', content: [{ type: 'text', text: 'hidden' }] },
    { id: 'u-1', messageType: 'user', content: [{ type: 'text', text: '# 需求\n\n请保留 **Markdown**。'}] },
    { id: 'a-1', messageType: 'assistant', content: [{ type: 'markdown', text: '```js\nconst answer = true;\n```\n[wbs-reply-done]: #' }] },
    { id: 'u-2', role: 'user', content: '继续。' },
    { id: 'a-2', role: 'assistant', content: [{ type: 'text', text: '第二次回复' }] },
  ]);
  assert.equal(markdown, '用户：\n\n# 需求\n\n请保留 **Markdown**。\n\n---\n\n助手：\n\n```js\nconst answer = true;\n```\n\n---\n\n用户：\n\n继续。\n\n---\n\n助手：\n\n第二次回复');
});

test('conversation usage keeps only terminal messages and groups credits by model', () => {
  const result = collectConversationUsage([
    { id: 'streaming', complete: false, usage: { inputTokens: 900, outputTokens: 40, credit: 9 }, extra: { modelId: 'a', modelName: 'Alpha' } },
    { id: 'a-1', complete: true, usage: { inputTokens: 100, outputTokens: 4, credit: 0.37 }, extra: { modelId: 'a', modelName: 'Alpha', isRequestTerminal: true } },
    { id: 'b-1', complete: true, usage: { inputTokens: 12, outputTokens: 3, credit: 0.11 }, extra: { modelId: 'b', modelName: 'Beta', isRequestTerminal: true } },
    { id: 'a-2', complete: true, usage: { inputTokens: 40, outputTokens: 5 }, extra: { modelId: 'a', modelName: 'Alpha', isRequestTerminal: true } },
    { id: 'c-1', complete: true, usage: { inputTokens: 0, outputTokens: 0, lastTokens: 20, credit: 0.05 }, extra: { modelId: 'c', isRequestTerminal: true } },
  ]);

  assert.equal(result.calls, 4);
  assert.equal(result.tokens, 184);
  assert.equal(result.credit, 0.53);
  assert.equal(result.creditKnown, false);
  assert.deepEqual(result.models.map(model => [model.modelId, model.calls, model.tokens, model.creditKnown]), [
    ['a', 2, 149, false],
    ['b', 1, 15, true],
    ['c', 1, 20, true],
  ]);
});

test('conversation usage does not double count repeated terminal snapshots', () => {
  const result = collectConversationUsage([
    { id: 'assistant-1', complete: true, usage: { inputTokens: 10, outputTokens: 2, lastTokens: 12, credit: 0.2 }, extra: { conversationRequestId: 'request-1', modelId: 'a', isRequestTerminal: true } },
    { id: 'assistant-1-final', complete: true, usage: { inputTokens: 10, outputTokens: 3, lastTokens: 13, credit: 0.3 }, extra: { conversationRequestId: 'request-1', modelId: 'a', isRequestTerminal: true } },
  ]);

  assert.equal(result.calls, 1);
  assert.equal(result.tokens, 13);
  assert.equal(result.credit, 0.3);
});

test('conversation usage UI uses a body-fixed mount, bottom spacer and message store', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'inject.js'), 'utf8');
  assert.match(source, /\.cr-message-list__content/);
  assert.match(source, /conversationUsage\.summary\.parentNode !== document\.body/);
  assert.match(source, /wbs-session-usage-spacer/);
  assert.match(source, /controller\.messageStore\.subscribe/);
  assert.match(source, /usage\.credit/);
  assert.match(source, /wbs-session-usage-popover/);
  assert.match(source, /position:fixed/);
  assert.match(source, /wbs-sess-usage-summary/);
  assert.match(source, /conversationUsageEnabled/);
  assert.doesNotMatch(source, /悬浮查看明细|Hover for details/);
  assert.doesNotMatch(source, /el\('strong', 'wbs-session-usage/);
  assert.match(source, /wbs-session-usage-popover\{[^}]*background:color-mix/);
  assert.match(source, /html\[data-wbs-theme-id="nebula"\] \.wbs-session-usage-copy:hover,[^}]*\.wbs-session-usage-copy:focus-visible\{[^}]*background:color-mix\(in srgb,var\(--wb-bg-popover,/);
  assert.match(source, /wbs-session-usage-summary\{[^}]*z-index:20/);
  assert.match(source, /wbs-session-usage-popover\{[^}]*z-index:21/);
  assert.match(source, /wbs-session-usage-summary\{[^}]*border:0[^}]*background:transparent/);
  assert.match(source, /wbs-session-usage-summary\{[^}]*cursor:pointer/);
  assert.match(source, /wbs-session-usage-detail-title\{[^}]*font-weight:700/);
  assert.match(source, /wbs-session-usage-summary\{[^}]*font-size:14px[^}]*line-height:18px/);
  assert.match(source, /wbs-session-usage-summary\{[^}]*background:transparent/);
  assert.match(source, /wbs-session-usage-detail-title\{[^}]*font-size:14px/);
  assert.match(source, /wbs-session-usage-detail-title-row\{[^}]*display:flex[^}]*align-items:center[^}]*justify-content:space-between/);
  assert.match(source, /detailTitleRow\.appendChild\(el\('div', 'wbs-session-usage-detail-total'/);
  assert.match(source, /wbs-session-usage-detail-row\{[^}]*font-size:12px/);
  assert.match(source, /wbs-session-usage-detail-note/);
  assert.match(source, /用量统计会随会话完成逐步更新/);
  assert.doesNotMatch(source, /部分会话尚未完成，当前 Token 和积分仅按已完成用量统计/);
  assert.match(source, /if \(open\) \{[\s\S]{0,260}closeSessionCopyNotice\(\)/);
  assert.match(source, /pollSessionCopyNotice[\s\S]{0,500}if \(state\.open\)/);
  assert.match(source, /return usageNumber\(value\) > 0 \? '≥' \+ formatted/);
  assert.match(source, /addEventListener\('scroll', scheduleConversationUsageScrollState, \{ passive: true \}\)/);
  assert.match(source, /var canScroll = maxScroll > 1/);
  assert.match(source, /var atBottom = canScroll && maxScroll - scrollElement\.scrollTop <= 4/);
  assert.match(source, /cr-message-list__bottom-mask/);
  assert.match(source, /var anchorBottom = anchorRect && anchorRect\.bottom/);
  assert.match(source, /window\.innerHeight - anchorBottom/);
  assert.match(source, /positionConversationUsage\(\);[\s\S]{0,120}updateConversationUsageScrollState\(\)/);
  assert.match(source, /wbs-session-usage-summary\.is-hidden/);
  assert.match(source, /conversationUsageHeadline\(state\)/);
  assert.match(source, /等待会话完成/);
  assert.match(source, /wbs-session-usage-copy/);
  assert.match(source, /复制整个会话/);
  assert.match(source, /event\.target\.closest\('\.wbs-session-usage-copy'\)/);
  assert.match(source, /listen\(copyButton, 'mouseenter', hideUsagePopover\)/);
  assert.match(source, /wbs-session-usage-copy-icon/);
  assert.match(source, /wbs-session-usage-copy\{[^}]*gap:6px[^}]*width:auto[^}]*min-width:34px[^}]*height:30px[^}]*padding:0 9px[^}]*border-radius:0[^}]*background:transparent[^}]*box-shadow:none/);
  assert.match(source, /wbs-session-usage-copy-label\{[^}]*width:auto[^}]*max-width:0[^}]*padding:0[^}]*text-align:left/);
  assert.match(source, /wbs-session-usage-copy:hover \.wbs-session-usage-copy-label[^']*max-width:72px/);
  assert.match(source, /wbs-session-usage-main\{[^}]*gap:9px[^}]*flex:0 1 auto/);
  assert.match(source, /wbs-session-usage-copy-icon svg\{[^}]*width:16px[^}]*height:16px[^}]*flex:0 0 16px/);
  assert.match(source, /wbs-session-usage-copy-icon \.wbs-session-usage-check-glyph\{[^}]*display:none/);
  assert.match(source, /wbs-session-usage-copy-icon\{[^}]*width:16px[^}]*flex:0 0 16px/);
  assert.doesNotMatch(source, /wbs-session-usage-copy-icon\{[^}]*transform:/);
  assert.match(source, /wbs-session-usage-check-glyph/);
  assert.match(source, /toast\('会话已复制到剪贴板', false, null, 'success'\)/);
  assert.doesNotMatch(source, /label\.textContent = '已复制'/);
  assert.match(source, /conversationMessagesToMarkdown/);
  assert.match(source, /messageStore\.getState\(\)/);
  assert.match(source, /surface\.conversation\.getBoundingClientRect/);
  assert.match(source, /alignmentRect = documentRect/);
  assert.match(source, /Math\.max\(4, window\.innerHeight - anchorBottom \+ 4\)/);
  assert.match(source, /var\(--wb-accent-blue/);
  assert.doesNotMatch(source, /conversation-finished-footer[\s\S]{0,120}usage/);
});

test('usage trend reserves horizontal label space so endpoint values stay visible', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'inject.js'), 'utf8');
  const chart = source.slice(source.indexOf('function renderUsageTrendChart'), source.indexOf('function usageTimeSegmentHtml'));
  assert.match(chart, /measureText\(/);
  assert.match(chart, /chartInset = Math\.max\(/);
  assert.match(chart, /chartRight = cssWidth - chartInset/);
});

test('credit model breakdown follows the selected account filter', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'inject.js'), 'utf8');
  const start = source.indexOf('var byModel = Object.create(null);');
  const end = source.indexOf("creditBody.innerHTML =", start);
  assert.ok(start >= 0 && end > start);
  assert.match(source.slice(start, end), /if \(ids\.indexOf\(item\.uid\) < 0\) return;/);
});

test('conversation usage reports cache unknown when the client store drops cache fields', () => {
  // 客户端 normalizeUsage 只保留 inputTokens/outputTokens/lastTokens/credit，
  // 缓存命中在进入 store 前就丢了，浮层因此只能标记为未知。
  const result = collectConversationUsage([
    { id: 'a-1', complete: true, usage: { inputTokens: 1000, outputTokens: 20, credit: 0.5 }, extra: { modelId: 'deepseek-v4.1-flash', isRequestTerminal: true } },
  ]);
  assert.equal(result.cacheKnown, false);
  assert.equal(result.cacheRead, 0);
  assert.equal(result.models[0].cacheKnown, false);
});

test('conversation usage still reads cache fields when a client version provides them', () => {
  const result = collectConversationUsage([
    { id: 'a-1', complete: true, usage: { inputTokens: 1000, outputTokens: 20, cacheReadTokens: 900, credit: 0.5 }, extra: { modelId: 'm', isRequestTerminal: true } },
  ]);
  assert.equal(result.cacheKnown, true);
  assert.equal(result.cacheRead, 900);
  assert.equal(result.models[0].cacheRead, 900);
});

test('remote usage state replaces store numbers for the same session only', () => {
  const store = {
    cacheKnown: false, calls: 2, inputTokens: 1000, outputTokens: 20, tokens: 1020,
    credit: 1.2, creditKnown: true, cacheRead: 0, records: [],
    models: [{ modelId: 'DeepSeek-V4.1-Flash', modelName: 'DeepSeek-V4.1-Flash', calls: 2, inputTokens: 1000, outputTokens: 20, tokens: 1020, credit: 1.2, creditKnown: true, cacheRead: 0, cacheKnown: false }],
  };
  const remote = {
    id: 'session-1',
    totals: { calls: 604, input: 115678819, output: 276368, cacheRead: 113992704, hitRate: 98.54, credit: 234.57 },
    byModel: [{ model: 'deepseek-v4.1-flash', calls: 604, input: 115678819, output: 276368, cacheRead: 113992704, credit: 234.57 }],
  };

  const next = remoteUsageState(store, remote, 'session-1');
  assert.equal(next.calls, 604);
  assert.equal(next.tokens, 115955187);
  assert.equal(next.cacheRead, 113992704);
  assert.equal(next.cacheHitRate, 98.54);
  assert.equal(next.credit, 234.57);
  // 模型标识大小写不同也要能对上，显示名沿用 store。
  assert.equal(next.models[0].modelName, 'DeepSeek-V4.1-Flash');
  assert.equal(next.models[0].cacheRead, 113992704);
  // 输入/输出必须与缓存同源，避免出现「输入 1.1M、缓存 124M」这种错位。
  assert.equal(next.models[0].inputTokens, 115678819);

  assert.equal(remoteUsageState(store, remote, 'session-2'), null, '会话切换时不套用上一个会话的统计');
  assert.equal(remoteUsageState(store, { ...remote, byModel: [] }, 'session-1'), null, '没有模型明细时不接管');
  assert.equal(remoteUsageState(store, { ...remote, totals: { ...remote.totals, calls: 0 } }, 'session-1'), null, '没有调用时不接管');
  assert.equal(remoteUsageState(store, { ...remote, totals: { ...remote.totals, input: 0 } }, 'session-1'), null, '没有输入时不接管');
});

test('remote usage state keeps store credit when the transcript has none', () => {
  const store = { credit: 3.5, creditKnown: true, models: [{ modelId: 'm', modelName: 'M' }] };
  const remote = {
    id: 's', totals: { calls: 3, input: 100, output: 10, cacheRead: 50, hitRate: 50, credit: 0 },
    byModel: [{ model: 'm', calls: 3, input: 100, output: 10, cacheRead: 50, credit: 0 }],
  };
  assert.equal(remoteUsageState(store, remote, 's').credit, 3.5);
});

test('conversation usage overlay backfills cache from the transcript endpoint', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'inject.js'), 'utf8');
  assert.match(source, /api\('\/api\/usage\/detail\?days=90&session=' \+ encodeURIComponent\(id\)\)/);
  assert.match(source, /function requestRemoteUsage\(\)[\s\S]{0,400}conversationUsage\.remotePending/);
  assert.match(source, /renderConversationUsage\(applyRemoteUsage\(collectConversationUsage\(messages\)\)\)/);
  assert.match(source, /var rate = typeof state\.cacheHitRate === 'number'/);
  // 非 WorkBuddy 客户端返回 400「不支持」，标记停用，避免每轮重试。
  assert.match(source, /\/不支持\/\.test\(String\(error\.payload\.error \|\| ''\)\)/);
});
