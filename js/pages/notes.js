import { generateWeeklyReport } from '../core/weekly.js';
import { deleteRecord, putRecord } from '../store.js';
import { STRINGS } from '../strings.js';

let currentSubTab = 'records';
let draftTodoTexts = [''];
let generatedDraftText = '';
let generatedMeta = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderSubTabs(reRender) {
  const S = STRINGS.notes;
  const bar = el('div', 'subtab-bar');
  const tabs = [
    { key: 'records', label: S.tabRecords },
    { key: 'questions', label: S.tabQuestions },
    { key: 'weekly', label: S.tabWeekly },
  ];
  for (const t of tabs) {
    const btn = el('button', `subtab-btn ${currentSubTab === t.key ? 'is-active' : ''}`, t.label);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      currentSubTab = t.key;
      reRender();
    });
    bar.appendChild(btn);
  }
  return bar;
}

function renderRecordsTab(notes, todayStr, onDataChanged, reRender) {
  const S = STRINGS.notes;
  const wrap = el('div', 'page-stack');

  const formCard = el('section', 'card');
  formCard.appendChild(el('h2', 'card-title', S.addRecordTitle));

  const dateIn = el('input', 'input');
  dateIn.type = 'date';
  dateIn.value = todayStr || new Date().toISOString().slice(0, 10);
  dateIn.style.marginTop = '6px';

  const advisorIn = el('textarea', 'input');
  advisorIn.rows = 2;
  advisorIn.placeholder = S.advisorSaidPlaceholder;
  advisorIn.style.marginTop = '6px';

  const decisionIn = el('textarea', 'input');
  decisionIn.rows = 2;
  decisionIn.placeholder = S.myDecisionPlaceholder;
  decisionIn.style.marginTop = '6px';

  const todoBox = el('div', '');
  todoBox.style.marginTop = '8px';
  todoBox.appendChild(el('strong', '', S.todosLabel));

  draftTodoTexts.forEach((val, idx) => {
    const row = el('div', '');
    row.style.display = 'flex';
    row.style.gap = '6px';
    row.style.marginTop = '6px';
    const inp = el('input', 'input');
    inp.type = 'text';
    inp.placeholder = `${S.todoItemPlaceholder} ${idx + 1}`;
    inp.value = val;
    inp.addEventListener('input', () => {
      draftTodoTexts[idx] = inp.value;
    });
    row.appendChild(inp);
    if (draftTodoTexts.length > 1) {
      const rmBtn = el('button', 'btn btn-secondary btn-sm', S.removeBtn);
      rmBtn.type = 'button';
      rmBtn.addEventListener('click', () => {
        draftTodoTexts.splice(idx, 1);
        reRender();
      });
      row.appendChild(rmBtn);
    }
    todoBox.appendChild(row);
  });

  const addTodoBtn = el('button', 'btn btn-secondary btn-sm', S.addTodoRowBtn);
  addTodoBtn.type = 'button';
  addTodoBtn.style.marginTop = '6px';
  addTodoBtn.addEventListener('click', () => {
    draftTodoTexts.push('');
    reRender();
  });
  todoBox.appendChild(addTodoBtn);

  const errP = el('p', 'field-hint', '');
  errP.style.color = '#c0392b';

  const saveBtn = el('button', 'btn btn-primary', S.saveRecordBtn);
  saveBtn.type = 'button';
  saveBtn.style.marginTop = '10px';
  saveBtn.addEventListener('click', async () => {
    const advisorSaid = advisorIn.value.trim();
    const myDecision = decisionIn.value.trim();
    const todos = draftTodoTexts
      .map((t) => t.trim())
      .filter(Boolean)
      .map((text, i) => ({
        id: `td-${Date.now()}-${i}`,
        text,
        done: false,
        doneDate: '',
      }));
    if (!advisorSaid && !myDecision && todos.length === 0) {
      errP.textContent = S.recordEmptyMsg;
      return;
    }
    await putRecord('note', {
      id: `note-${Date.now()}`,
      kind: 'meeting',
      date: dateIn.value.trim() || todayStr,
      advisorSaid,
      myDecision,
      todos,
      createdAt: new Date().toISOString(),
    });
    draftTodoTexts = [''];
    await onDataChanged();
  });

  formCard.appendChild(dateIn);
  formCard.appendChild(advisorIn);
  formCard.appendChild(decisionIn);
  formCard.appendChild(todoBox);
  formCard.appendChild(errP);
  formCard.appendChild(saveBtn);
  wrap.appendChild(formCard);

  const meetings = notes
    .filter((n) => n && n.kind !== 'activity')
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  if (meetings.length === 0) {
    const empty = el('section', 'card');
    empty.appendChild(el('p', 'field-hint', S.noRecordsYet));
    wrap.appendChild(empty);
  } else {
    for (const m of meetings) {
      const card = el('section', 'card');
      const top = el('div', 'row-between');
      top.appendChild(el('strong', '', m.date || '未写日期'));
      const delBtn = el('button', 'btn btn-link btn-sm', S.deleteRecordBtn);
      delBtn.type = 'button';
      delBtn.style.color = '#c0392b';
      delBtn.addEventListener('click', async () => {
        await deleteRecord('note', m.id);
        await onDataChanged();
      });
      top.appendChild(delBtn);
      card.appendChild(top);

      if (m.advisorSaid) card.appendChild(el('p', 'card-text', `${S.advisorSaidLabel}${m.advisorSaid}`));
      if (m.myDecision) card.appendChild(el('p', 'card-text', `${S.myDecisionLabel}${m.myDecision}`));

      const todos = Array.isArray(m.todos) ? m.todos : [];
      if (todos.length > 0) {
        const list = el('div', '');
        list.style.marginTop = '6px';
        todos.forEach((td, idx) => {
          const row = el('label', '');
          row.style.display = 'flex';
          row.style.alignItems = 'center';
          row.style.gap = '8px';
          row.style.marginTop = '4px';
          const cb = el('input', '');
          cb.type = 'checkbox';
          cb.checked = Boolean(td.done);
          cb.addEventListener('change', async () => {
            const nextDone = cb.checked;
            const nextTodos = todos.map((item, i) =>
              i === idx ? { ...item, done: nextDone, doneDate: nextDone ? todayStr : '' } : item
            );
            await putRecord('note', { ...m, todos: nextTodos });
            if (nextDone) {
              await putRecord('note', {
                id: `act-${Date.now()}`,
                kind: 'activity',
                date: todayStr,
                text: `完成待办 ${td.text}`,
              });
            }
            await onDataChanged();
          });
          const txt = el('span', td.done ? 'field-hint' : '', td.done ? `${td.text}（完成于 ${td.doneDate || '-'}）` : td.text);
          if (td.done) txt.style.textDecoration = 'line-through';
          row.appendChild(cb);
          row.appendChild(txt);
          list.appendChild(row);
        });
        card.appendChild(list);
      }

      wrap.appendChild(card);
    }
  }

  return wrap;
}

function renderQuestionsTab(questions, notes, todayStr, onDataChanged) {
  const S = STRINGS.notes;
  const wrap = el('div', 'page-stack');

  const qCard = el('section', 'card');
  qCard.appendChild(el('h2', 'card-title', S.questionsTitle));
  if (questions.length === 0) {
    qCard.appendChild(el('p', 'field-hint', S.noQuestionsYet));
  } else {
    for (const q of questions) {
      const box = el('div', '');
      box.style.borderTop = '1px solid #eceef2';
      box.style.padding = '10px 0';
      const top = el('div', 'row-between');
      top.appendChild(el('strong', '', `${q.id || ''} ${q.text || ''}`));
      top.appendChild(el('span', `badge ${q.answered ? 'badge-ok' : 'badge-warn'}`, q.answered ? S.answeredLabel : S.unansweredLabel));
      box.appendChild(top);

      const ansIn = el('input', 'input');
      ansIn.type = 'text';
      ansIn.placeholder = S.answerPlaceholder;
      ansIn.value = q.answer || '';
      ansIn.style.marginTop = '6px';

      const btnRow = el('div', 'btn-row');
      btnRow.style.marginTop = '6px';
      const markBtn = el('button', 'btn btn-primary btn-sm', S.markAnsweredBtn);
      markBtn.type = 'button';
      markBtn.addEventListener('click', async () => {
        await putRecord('question', {
          ...q,
          answered: true,
          answer: ansIn.value.trim() || '已沟通答复',
          answeredDate: todayStr,
        });
        await onDataChanged();
      });
      btnRow.appendChild(markBtn);

      if (q.answered) {
        const undoBtn = el('button', 'btn btn-secondary btn-sm', S.unmarkAnsweredBtn);
        undoBtn.type = 'button';
        undoBtn.addEventListener('click', async () => {
          await putRecord('question', { ...q, answered: false });
          await onDataChanged();
        });
        btnRow.appendChild(undoBtn);
      }

      box.appendChild(ansIn);
      box.appendChild(btnRow);
      qCard.appendChild(box);
    }
  }
  wrap.appendChild(qCard);

  const actCard = el('section', 'card');
  actCard.appendChild(el('h3', 'card-title', S.activityTitle));
  const logs = notes
    .filter((n) => n && n.kind === 'activity')
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  if (logs.length === 0) {
    actCard.appendChild(el('p', 'field-hint', S.noActivityYet));
  } else {
    for (const log of logs.slice(0, 30)) {
      const p = el('p', 'field-hint', `${log.date} · ${log.text}`);
      p.style.margin = '4px 0';
      actCard.appendChild(p);
    }
  }
  wrap.appendChild(actCard);

  return wrap;
}

function renderWeeklyTab(snapshot, todayStr, reRender) {
  const S = STRINGS.notes;
  const wrap = el('div', 'page-stack');
  const card = el('section', 'card');
  card.appendChild(el('h2', 'card-title', S.weeklyTitle));
  card.appendChild(el('p', 'field-hint', S.weeklyDesc));

  const genBtn = el('button', 'btn btn-primary', S.genWeeklyBtn);
  genBtn.type = 'button';
  genBtn.style.marginTop = '8px';
  genBtn.addEventListener('click', () => {
    const rep = generateWeeklyReport(snapshot, todayStr);
    generatedDraftText = rep.text;
    generatedMeta = rep;
    reRender();
  });
  card.appendChild(genBtn);

  if (generatedMeta) {
    card.appendChild(
      el('p', 'field-hint', `${S.weekRangeLabel}${generatedMeta.weekStart} 至 ${generatedMeta.weekEnd}`)
    );
  }

  const area = el('textarea', 'input');
  area.rows = 12;
  area.placeholder = S.weeklyPlaceholder;
  area.value = generatedDraftText;
  area.style.marginTop = '8px';

  const countP = el('p', 'field-hint', '');
  const updateCount = () => {
    const len = area.value.length;
    countP.textContent = len > 600
      ? `${S.charCountPrefix}${len} 字（${S.overLimitWarn}）`
      : `${S.charCountPrefix}${len} 字`;
    countP.style.color = len > 600 ? '#c0392b' : '';
  };
  updateCount();
  area.addEventListener('input', () => {
    generatedDraftText = area.value;
    updateCount();
  });

  const copyBtn = el('button', 'btn btn-secondary', S.copyWeeklyBtn);
  copyBtn.type = 'button';
  copyBtn.style.marginTop = '8px';
  const copyMsg = el('p', 'field-hint', '');
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(area.value);
      copyMsg.textContent = S.copiedMsg;
    } catch {
      area.select();
      copyMsg.textContent = S.copyManualMsg;
    }
  });

  card.appendChild(area);
  card.appendChild(countP);
  card.appendChild(copyBtn);
  card.appendChild(copyMsg);
  wrap.appendChild(card);

  return wrap;
}

export function renderNotesPage({ snapshot, todayStr, onDataChanged }) {
  const container = el('div', 'page-stack');
  const rerenderLocal = () => {
    const fresh = renderNotesPage({ snapshot, todayStr, onDataChanged });
    container.replaceWith(fresh);
  };

  container.appendChild(renderSubTabs(rerenderLocal));

  const notes = (snapshot && Array.isArray(snapshot.note) && snapshot.note) || [];
  const questions = (snapshot && Array.isArray(snapshot.question) && snapshot.question) || [];

  if (currentSubTab === 'questions') {
    container.appendChild(renderQuestionsTab(questions, notes, todayStr, onDataChanged));
  } else if (currentSubTab === 'weekly') {
    container.appendChild(renderWeeklyTab(snapshot, todayStr, rerenderLocal));
  } else {
    container.appendChild(renderRecordsTab(notes, todayStr, onDataChanged, rerenderLocal));
  }

  return container;
}
