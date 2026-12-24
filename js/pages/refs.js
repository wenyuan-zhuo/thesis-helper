import { STRINGS } from '../strings.js';

export function renderPlaceholderPage(titleText) {
  const card = document.createElement('section');
  card.className = 'card card-placeholder';

  const badge = document.createElement('span');
  badge.className = 'pill';
  badge.textContent = titleText;

  const title = document.createElement('h2');
  title.className = 'card-title';
  title.textContent = STRINGS.underConstruction.title;

  const desc = document.createElement('p');
  desc.className = 'card-text';
  desc.textContent = STRINGS.underConstruction.desc;

  card.appendChild(badge);
  card.appendChild(title);
  card.appendChild(desc);
  return card;
}

export function renderRefsPage() {
  return renderPlaceholderPage(STRINGS.nav.refs);
}
