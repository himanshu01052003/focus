function credentials({ read, write, canEncrypt }) {
  let values = { token: '', webhook: '' };
  let saving = Promise.resolve();
  const status = () => ({ todoist: Boolean(values.token), webhook: Boolean(values.webhook), persistent: canEncrypt() });
  return {
    status,
    values: () => values,
    async restore() {
      const saved = await read().catch(() => ({}));
      values = { token: typeof saved.token === 'string' ? saved.token : '', webhook: typeof saved.webhook === 'string' ? saved.webhook : '' };
    },
    save(patch) {
      const run = saving.then(async () => {
        const next = { ...values };
        for (const key of ['token', 'webhook']) {
          if (!Object.hasOwn(patch, key)) continue;
          const value = patch[key];
          if (typeof value !== 'string' || value.length > 4096) throw new Error('Invalid connection setting.');
          next[key] = value.trim();
        }
        if (next.token && !/^[\w-]{10,256}$/.test(next.token)) throw new Error('Enter a valid Todoist API token.');
        if (next.webhook) webhookUrl(next.webhook);
        await write(next);
        values = next;
        return status();
      });
      saving = run.catch(() => {});
      return run;
    }
  };
}

async function todoistRequest(token, path, options = {}) {
  if (!token) throw new Error('Enter your Todoist API token in Settings first.');
  const response = await fetch('https://api.todoist.com/api/v1/tasks' + path, {
    ...options, headers: { Authorization: 'Bearer ' + token, ...options.headers },
    redirect: 'error', signal: AbortSignal.timeout(15_000)
  });
  if (!response.ok) throw new Error('Todoist returned HTTP ' + response.status + '.');
  return response;
}

const todoist = {
  async list(token) {
    const tasks = [];
    let cursor = '';
    do {
      const page = await (await todoistRequest(token, cursor ? '?cursor=' + encodeURIComponent(cursor) : '')).json();
      if (!Array.isArray(page.results)) throw new Error('Todoist returned an invalid task list.');
      for (const item of page.results) tasks.push({ id: String(item.id), title: item.content, notes: item.description || '',
        due: item.due?.date || '', recurring: item.due?.is_recurring === true });
      if (page.next_cursor && page.next_cursor === cursor) throw new Error('Todoist repeated a task page.');
      cursor = page.next_cursor;
    } while (cursor);
    return tasks;
  },
  async set(token, id, done, requestId) {
    if (typeof id !== 'string' || !/^[\w-]{1,96}$/.test(id) || typeof done !== 'boolean' ||
      typeof requestId !== 'string' || !/^[\w.-]{1,100}$/.test(requestId)) throw new Error('Invalid Todoist task update.');
    await todoistRequest(token, '/' + id + (done ? '/close' : '/reopen'), { method: 'POST', headers: { 'X-Request-Id': requestId } });
    return true;
  }
};

function webhookUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url;
  } catch { /* Present a description that omits the invalid URL. */ }
  throw new Error('Enter a valid HTTPS webhook URL.');
}

async function webhook(url, event) {
  if (!url) throw new Error('Add a webhook URL in Settings first.');
  const response = await fetch(webhookUrl(url), { method: 'POST', headers: { 'Content-Type': 'application/json' },
    redirect: 'error', signal: AbortSignal.timeout(15_000), body: JSON.stringify(event) });
  await response.body?.cancel();
  if (!response.ok) throw new Error('Webhook returned HTTP ' + response.status + '.');
  return true;
}

module.exports = { credentials, todoist, webhook };
