import { PALETTE } from "./app-config.js";

export function createAppTemplate() {
	return `
		<main class="app-shell" aria-label="Редактор полигонов">
			<div class="canvas-frame" data-canvas-wrap>
				<canvas aria-label="Холст редактора полигонов" tabindex="0"></canvas>
				<div class="empty-hint" data-empty-hint>
					<div class="empty-mark" aria-hidden="true"></div>
					<strong>Создайте первый полигон</strong>
				</div>
			</div>

			<aside class="control-panel" data-control-panel aria-label="Панель управления редактором">
				<div class="status-card" aria-live="polite">
					<strong data-count>0 полигонов</strong>
					<span data-selection>Ничего не выбрано</span>
				</div>

				<div class="toolbar" aria-label="Действия с полигонами">
					<button type="button" class="primary-action" data-action="generate" aria-keyshortcuts="Control+G" title="Сгенерировать полигон (Ctrl+G)"><span>Создать</span></button>
					<button type="button" data-action="delete" aria-keyshortcuts="Delete" title="Удалить выбранный (Delete)"><span>Удалить</span></button>
					<button type="button" data-action="delete-all" aria-keyshortcuts="Control+Delete" title="Удалить все полигоны (Ctrl+Delete)"><span>Очистить поле</span></button>
					<button type="button" data-action="undo" aria-keyshortcuts="Control+Z" title="Отменить (Ctrl+Z)"><span>Назад</span></button>
					<button type="button" data-action="redo" aria-keyshortcuts="Control+Y Control+Shift+Z" title="Повторить (Ctrl+Y / Ctrl+Shift+Z)"><span>Вперёд</span></button>
				</div>

				<div class="color-control">
					<span>Цвет выбранного</span>
					<span class="color-dot" data-color-dot aria-hidden="true"></span>
				</div>
				<div class="color-palette" data-color-palette aria-label="Выбор цвета выбранного полигона">
					${PALETTE.map(
						(color) =>
							`<button type="button" class="palette-dot" data-palette-color="${color}" style="--dot-color: ${color}" aria-label="Выбрать цвет ${color}" title="${color}"></button>`,
					).join("")}
				</div>

				<div class="json-actions" aria-label="Импорт и экспорт JSON">
					<button type="button" data-action="export" title="Экспортировать JSON"><span>Экспорт</span></button>
					<button type="button" data-action="import" title="Импортировать JSON"><span>Импорт</span></button>
					<input type="file" data-scene-file accept="application/json,.json" aria-label="Выбрать JSON файл" />
				</div>
			</aside>

			<div class="toast" data-toast role="status" aria-live="assertive"></div>
		</main>
	`;
}
