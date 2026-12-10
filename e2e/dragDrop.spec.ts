import type { Page } from '@playwright/test';

import { test, expect } from './fixtures';

const DROPPED_POLICY = `apiVersion: projectcalico.org/v3
kind: NetworkPolicy
metadata:
  name: dropped-policy
  namespace: shop
spec:
  selector: app == "web"
  types:
    - Ingress
  ingress:
    - action: Allow
      source:
        selector: app == "frontend"`;

type DropPayload =
  | { kind: 'file'; name: string; content: string }
  | { kind: 'file'; name: string; filledTo: number }
  | { kind: 'text'; text: string };

/**
 * Drags the payload over the middle of the editor text and drops it there, as a
 * browser does: dragenter, dragover, drop. Returns whether the page cancelled the drop.
 */
async function dropOnEditor(page: Page, payload: DropPayload): Promise<boolean> {
  const editor = page.locator('.cm-content');
  const box = await editor.boundingBox();
  if (!box) throw new Error('The editor is not visible');
  return editor.evaluate((el, { payload, x, y }) => {
    const data = new DataTransfer();
    if (payload.kind === 'text') {
      data.setData('text/plain', payload.text);
    } else {
      const content = 'content' in payload ? payload.content : '#'.repeat(payload.filledTo);
      data.items.add(new File([content], payload.name, { type: 'application/yaml' }));
    }
    let cancelled = false;
    for (const type of ['dragenter', 'dragover', 'drop']) {
      const event = new DragEvent(type, {
        bubbles: true, cancelable: true, dataTransfer: data, clientX: x, clientY: y,
      });
      el.dispatchEvent(event);
      if (type === 'drop') cancelled = event.defaultPrevented;
    }
    return cancelled;
  }, { payload, x: box.x + box.width / 2, y: box.y + 8 });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.cm-content')).toContainText('name: default-deny-all');
});

test('dropping a YAML file replaces the editor content with it', async ({ page }) => {
  const cancelled = await dropOnEditor(page, { kind: 'file', name: 'dropped.yaml', content: DROPPED_POLICY });

  expect(cancelled).toBe(true);
  const editor = page.locator('.cm-content');
  await expect(editor).toContainText('name: dropped-policy');
  await expect(editor).not.toContainText('default-deny-all');
  await expect(page.locator('.react-flow__node').filter({ hasText: 'dropped-policy' })).toBeVisible();
});

test('dropping a file over the size cap shows an error and leaves the YAML as it was', async ({ page }) => {
  const cancelled = await dropOnEditor(page, { kind: 'file', name: 'huge.yaml', filledTo: 1_000_001 });

  expect(cancelled).toBe(true);
  await expect(page.getByText('Imported file is too large.')).toBeVisible();
  const editor = page.locator('.cm-content');
  await expect(editor).toContainText('name: default-deny-all');
  await expect(editor).not.toContainText('####');
});

test('dropping text into the editor still inserts it', async ({ page }) => {
  await dropOnEditor(page, { kind: 'text', text: '# dropped comment' });

  const editor = page.locator('.cm-content');
  await expect(editor).toContainText('# dropped comment');
  await expect(editor).toContainText('name: default-deny-all');
});
