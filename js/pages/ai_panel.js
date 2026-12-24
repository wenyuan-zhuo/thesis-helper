import {
  DEFAULT_DEEPSEEK_MODEL,
  buildAiPayload,
  parseFiveColumnReply,
  requestDeepSeekChat,
} from '../core/ai_client.js';
import { guardAiReply } from '../core/guard.js';
import { deleteRecord, getMeta, getSecret, putRecord } from '../store.js';
import { STRINGS } from '../strings.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export function renderAiRefineCard({ snapshot, ruleResult, todayStr }) {
  const S = STRINGS.ai;
  const card = el('section', 'card');
  const head = el('h3', 'section-label-tight', S.cardTitle);
  card.appendChild(head);

  const body = el('div', '');
  body.appendChild(el('p', 'field-hint', S.loadingKeyHint));
  card.appendChild(body);

  let includeNotes = false;
  let previewVisible = false;

  getSecret('deepseek_key')
    .then(async (apiKey) => {
      body.replaceChildren();
      if (!apiKey || !String(apiKey).trim()) {
        body.appendChild(el('p', 'field-hint', S.noKeyQuietGuide));
        return;
      }

      const modelMeta = await getMeta('deepseek_model').catch(() => null);
      const selectedModel = (modelMeta && modelMeta.value) || DEFAULT_DEEPSEEK_MODEL;

      const logs = ((snapshot && Array.isArray(snapshot.aiLog) && snapshot.aiLog) || []).sort((a, b) =>
        String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      );

      // 开关：导师意见默认不发
      const optLabel = el('label', '');
      optLabel.style.display = 'flex';
      optLabel.style.alignItems = 'center';
      optLabel.style.gap = '6px';
      optLabel.style.marginTop = '6px';
      const optCb = el('input', '');
      optCb.type = 'checkbox';
      optCb.checked = includeNotes;
      optLabel.appendChild(optCb);
      optLabel.appendChild(el('span', 'field-hint', S.includeNotesLabel));
      body.appendChild(optLabel);

      const previewBox = el('pre', '');
      previewBox.hidden = true;
      previewBox.style.whiteSpace = 'pre-wrap';
      previewBox.style.wordBreak = 'break-word';
      previewBox.style.fontSize = '12px';
      previewBox.style.background = '#f7f8fa';
      previewBox.style.padding = '8px';
      previewBox.style.borderRadius = '8px';
      previewBox.style.maxHeight = '240px';
      previewBox.style.overflow = 'auto';

      const refreshPreview = () => {
        const built = buildAiPayload({
          snapshot,
          ruleResult: {
            mainTask: ruleResult.mainTask,
            steps: ruleResult.steps,
            doneCriteria: ruleResult.doneCriteria,
            topRisk: ruleResult.maxRisk || ruleResult.topRisk || '',
            questions: (ruleResult.advisorQuestions || []).map((q) => q.text || String(q)),
          },
          todayStr,
          includeNotes,
          secretKey: apiKey,
        });
        previewBox.textContent = built.previewText;
        return built;
      };

      optCb.addEventListener('change', () => {
        includeNotes = optCb.checked;
        if (previewVisible) refreshPreview();
      });

      const btnRow = el('div', 'btn-row');
      btnRow.style.marginTop = '8px';
      const previewBtn = el('button', 'btn btn-secondary btn-sm', S.previewBtn);
      previewBtn.type = 'button';
      const sendBtn = el('button', 'btn btn-primary btn-sm', S.refineBtn);
      sendBtn.type = 'button';
      btnRow.appendChild(previewBtn);
      btnRow.appendChild(sendBtn);
      body.appendChild(btnRow);
      body.appendChild(previewBox);

      previewBtn.addEventListener('click', () => {
        previewVisible = !previewVisible;
        previewBox.hidden = !previewVisible;
        if (previewVisible) refreshPreview();
      });

      const statusP = el('p', 'field-hint', '');
      statusP.style.marginTop = '6px';
      body.appendChild(statusP);

      const resultBox = el('div', '');
      resultBox.style.marginTop = '8px';
      body.appendChild(resultBox);

      const renderGuardFlags = (target, replyText) => {
        const guard = guardAiReply(replyText, (snapshot && snapshot.ref) || []);
        if (!guard.ok) {
          const warnBox = el('div', '');
          warnBox.style.marginTop = '6px';
          warnBox.style.padding = '8px';
          warnBox.style.background = '#fdecea';
          warnBox.style.borderRadius = '8px';
          warnBox.style.color = '#b71c1c';
          warnBox.appendChild(el('strong', '', S.guardTitle));
          for (const fl of guard.flags) {
            warnBox.appendChild(el('p', 'field-hint', `「${fl.text}」：${fl.reason}`));
          }
          target.appendChild(warnBox);
        }
      };

      const renderAssistantEntry = (content, parseMeta = null) => {
        const box = el('div', '');
        box.style.borderTop = '1px solid #eceef2';
        box.style.padding = '8px 0';
        box.appendChild(el('span', 'badge badge-warn', S.aiBadge));
        if (parseMeta && !parseMeta.ok) {
          box.appendChild(el('p', 'field-hint', parseMeta.reason));
          box.appendChild(el('p', 'card-text', `${S.fallbackMainPrefix}${ruleResult.mainTask || ''}`));
        } else if (parseMeta && parseMeta.ok) {
          const cols = parseMeta.columns;
          box.appendChild(el('p', 'card-text', `主任务：${cols.mainTask}`));
          box.appendChild(el('p', 'card-text', `具体步骤：${cols.steps.join('；')}`));
          box.appendChild(el('p', 'card-text', `完成标准：${cols.doneCriteria}`));
          box.appendChild(el('p', 'card-text', `最大风险：${cols.topRisk}`));
          box.appendChild(el('p', 'card-text', `要问导师的问题：${cols.questions.join('；')}`));
        } else {
          const p = el('p', 'card-text', content);
          p.style.whiteSpace = 'pre-wrap';
          box.appendChild(p);
        }
        renderGuardFlags(box, content);
        return box;
      };

      const renderHistory = (historyLogs) => {
        resultBox.replaceChildren();
        for (const item of historyLogs.slice(-8)) {
          if (item.role === 'user') {
            const p = el('p', 'field-hint', `我：${item.shortLabel || item.content}`);
            p.style.margin = '4px 0';
            resultBox.appendChild(p);
          } else {
            const parsed = item.isRefine ? parseFiveColumnReply(item.content) : null;
            resultBox.appendChild(renderAssistantEntry(item.content, parsed));
          }
        }
      };

      const curLogs = [...logs];
      renderHistory(curLogs);

      sendBtn.addEventListener('click', async () => {
        const built = refreshPreview();
        sendBtn.disabled = true;
        statusP.textContent = S.sendingMsg;
        try {
          const messages = [
            { role: 'system', content: built.systemPrompt },
            { role: 'user', content: built.userMessage },
          ];
          const res = await requestDeepSeekChat({
            apiKey,
            model: selectedModel,
            messages,
          });
          if (!res.ok) {
            statusP.textContent = res.error;
            return;
          }
          const userRec = {
            id: `ai-u-${Date.now()}`,
            role: 'user',
            shortLabel: S.refineRequestLabel,
            content: built.userMessage,
            createdAt: new Date().toISOString(),
          };
          const botRec = {
            id: `ai-a-${Date.now() + 1}`,
            role: 'assistant',
            isRefine: true,
            content: res.content,
            createdAt: new Date().toISOString(),
          };
          await putRecord('aiLog', userRec);
          await putRecord('aiLog', botRec);
          curLogs.push(userRec, botRec);
          renderHistory(curLogs);
          statusP.textContent = `${S.modelUsedPrefix}${selectedModel}`;
        } finally {
          sendBtn.disabled = false;
        }
      });

      // 追问区
      const followWrap = el('div', '');
      followWrap.style.marginTop = '10px';
      followWrap.style.borderTop = '1px solid #eceef2';
      followWrap.style.paddingTop = '8px';
      const followIn = el('input', 'input');
      followIn.type = 'text';
      followIn.placeholder = S.followUpPlaceholder;
      const followRow = el('div', 'btn-row');
      followRow.style.marginTop = '6px';
      const askBtn = el('button', 'btn btn-secondary btn-sm', S.followUpBtn);
      askBtn.type = 'button';
      const clearBtn = el('button', 'btn btn-secondary btn-sm', S.clearChatBtn);
      clearBtn.type = 'button';
      followRow.appendChild(askBtn);
      followRow.appendChild(clearBtn);
      followWrap.appendChild(followIn);
      followWrap.appendChild(followRow);
      body.appendChild(followWrap);

      askBtn.addEventListener('click', async () => {
        const q = followIn.value.trim();
        if (!q) return;
        const built = refreshPreview();
        askBtn.disabled = true;
        statusP.textContent = S.sendingMsg;
        try {
          const recent = curLogs.slice(-6).map((m) => ({
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: String(m.content || ''),
          }));
          const messages = [
            { role: 'system', content: built.systemPrompt },
            ...recent,
            { role: 'user', content: q },
          ];
          const res = await requestDeepSeekChat({
            apiKey,
            model: selectedModel,
            messages,
          });
          if (!res.ok) {
            statusP.textContent = res.error;
            return;
          }
          const userRec = {
            id: `ai-u-${Date.now()}`,
            role: 'user',
            shortLabel: q,
            content: q,
            createdAt: new Date().toISOString(),
          };
          const botRec = {
            id: `ai-a-${Date.now() + 1}`,
            role: 'assistant',
            isRefine: false,
            content: res.content,
            createdAt: new Date().toISOString(),
          };
          await putRecord('aiLog', userRec);
          await putRecord('aiLog', botRec);
          curLogs.push(userRec, botRec);
          followIn.value = '';
          renderHistory(curLogs);
          statusP.textContent = `${S.modelUsedPrefix}${selectedModel}`;
        } finally {
          askBtn.disabled = false;
        }
      });

      clearBtn.addEventListener('click', async () => {
        for (const m of curLogs) {
          if (m && m.id) await deleteRecord('aiLog', m.id);
        }
        curLogs.length = 0;
        renderHistory(curLogs);
        statusP.textContent = S.clearedChatMsg;
      });
    })
    .catch(() => {
      body.replaceChildren(el('p', 'field-hint', S.noKeyQuietGuide));
    });

  return card;
}
