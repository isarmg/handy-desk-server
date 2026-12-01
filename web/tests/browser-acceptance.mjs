import assert from 'node:assert/strict';
import { chromium, expect, firefox } from '@playwright/test';
import { preview } from 'vite';

const admin = { authenticated: true, user_id: 'A'.repeat(43), username: 'admin@example.test', role: 'admin', csrf_token: 'C'.repeat(43) };
const account = { username: 'alice@example.test', token: 'a'.repeat(64) };
const diagnostics = { backend: 'rustdesk', execution_mode: 'embedded', integration_state: 'ready', rustdesk_version: '1.5.1' };
const capabilities = { protocol: 'device-management/4', client_version: '4.0.0', role: 'controlled', os: 'windows_x86_64', backend: 'rustdesk', execution_mode: 'embedded', diagnostics: true };
const host = { id: 'host', name: '办公室电脑', role: 'controlled', backend: 'rustdesk', account_managed: false, addresses: [{ host: '192.168.1.10', port: 21118 }, { host: 'office.example', port: 21118 }], addresses_at_micros: 1750000000000000, registered: true, pairing_pending: false, revoked: false, client_online: true, diagnostics, capabilities, last_seen_at_micros: 1750000000000000 };
const controller = { ...host, id: 'controller', name: '我的手机', role: 'controller', addresses: [], diagnostics: null, capabilities: { ...capabilities, role: 'controller' } };
const secondHost = { ...host, id: 'other-host', name: '备用电脑' };
const accountHost = { ...host, id: 'account-host', name: '账号设备', account_managed: true };
const jsonError = (status, code) => ({ status, json: { code, message: code } });

const maxEmail = 'a'.repeat(60) + '@b.c';
const maxPassword = 'A1!@'.repeat(256);
const credentialBoundaryFailures = [];

async function checkCredentialBoundary(page, input, submit, field, limit, suffix, afterEdit) {
  async function insert(text) {
    await input.fill('');
    await input.focus();
    await page.keyboard.insertText(text);
    await afterEdit?.();
  }

  await insert(limit);
  await expect(input).toHaveValue(limit);
  await expect(submit).toBeEnabled();

  const overflow = limit + suffix;
  await insert(overflow);
  const retained = await input.inputValue();
  const submitEnabled = await submit.isEnabled();
  if (retained !== overflow || submitEnabled) credentialBoundaryFailures.push({
    engine: page.context().browser().browserType().name(), field, inserted: overflow.length,
    retained: retained.length, exactValidPrefix: retained === limit, submitEnabled,
  });
}

async function accountScenario(page, url) {
  let grants = [], session = false, registrationCount = 0;
  const anotherAccount = { username: 'dana@example.test', token: 'd'.repeat(64) };
  let anotherGrant = false;
  let devicesUnavailable = true, grantsUnavailable = true;
  let grantWrite, deviceRead;
  let deviceList = [host, secondHost, controller];
  await page.route('**/api/v1/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/v1/auth/session') return route.fulfill(jsonError(401, 'auth.session_required'));
    if (path === '/api/v1/account/register') {
      assert.deepEqual(request.postDataJSON(), { username: 'alice@example.test', password: 'Testing-only-password!' });
      registrationCount++;
      return route.fulfill({ status: 201, json: { username: 'alice@example.test' } });
    }
    if (path === '/api/v1/account/login') {
      const login = request.postDataJSON();
      session = login.username === anotherAccount.username ? anotherAccount : account;
      assert.deepEqual(login, { username: session.username, password: 'Testing-only-password!' });
      return route.fulfill({ json: session });
    }
    assert.ok(session);
    assert.equal(request.headers().authorization, `Bearer ${session.token}`);
    assert.equal(request.headers()['x-csrf-token'], undefined);
    if (path.endsWith('/devices')) {
      await deviceRead;
      return route.fulfill(devicesUnavailable ? jsonError(503, 'unavailable')
        : { json: deviceList.map(device => ({ ...device, account_managed: true })) });
    }
    if (path.endsWith('/grants')) return route.fulfill(grantsUnavailable ? jsonError(503, 'unavailable') : {
      json: anotherGrant ? [...grants, { username: 'carol@example.test', device_ids: [secondHost.id] }] : grants,
    });
    if (path.endsWith('/grants/bob%40example.test')) {
      assert.equal(request.method(), 'PUT');
      const { device_ids } = request.postDataJSON();
      assert.deepEqual(device_ids, grants.length ? [] : [host.id]);
      await grantWrite;
      grants = device_ids.length ? [{ username: 'bob@example.test', device_ids }] : [];
      grantsUnavailable = true;
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/logout')) {
      session = false;
      return route.fulfill({ status: 204 });
    }
    throw new Error(`Unexpected account API request ${path}`);
  });

  await page.goto(url);
  await expect(page).toHaveTitle('Handy Desk Server');
  await page.getByRole('button', { name: '注册账号', exact: true }).click();
  const form = page.locator('form');
  const email = form.getByLabel('账号邮箱');
  const password = form.getByLabel('密码');
  const register = form.getByRole('button', { name: '注册账号' });
  await email.fill('Alice@example.test');
  await password.fill('Testing-only-password!');
  await expect(register).toBeDisabled();
  await email.fill('alice@example.test');
  await password.fill('Testing only password!');
  await expect(register).toBeDisabled();
  await password.fill('Testing-only-password!');
  await checkCredentialBoundary(page, email, register, 'registration email', maxEmail, 'd');
  await email.fill('alice@example.test');
  await checkCredentialBoundary(page, password, register, 'registration password', maxPassword, 'Z');
  await password.fill('Testing-only-password!');
  await register.click();
  await expect(page.getByRole('status', { name: '' })).toContainText('账号已创建');
  assert.equal(registrationCount, 1);
  const status = page.getByRole('status');
  const refresh = page.getByRole('button', { name: '刷新', exact: true });
  const empty = '在客户端登录此账号后，设备将显示在这里。';
  let releaseDeviceRead, liveRegion;
  const pauseDevices = () => new Promise(resolve => { releaseDeviceRead = resolve; });
  deviceRead = pauseDevices();
  try {
    await password.fill('Testing-only-password!');
    await password.press('Enter');
    await expect(status).toHaveText('正在读取设备…');
    liveRegion = await status.elementHandle();
    releaseDeviceRead();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByText('正在读取设备…')).toHaveCount(0);
    await page.getByRole('button', { name: '我的设备', exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: '访问设置', exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(refresh).toBeFocused();
    const previousDevices = deviceList;
    deviceList = [];
    devicesUnavailable = false;
    deviceRead = pauseDevices();
    await page.keyboard.press('Enter');
    await expect(status).toHaveText('正在读取设备…');
    releaseDeviceRead();
    await expect(page.getByText(empty)).toBeVisible();
    await expect(status).toHaveText(empty);
    await expect(status).toHaveAttribute('aria-atomic', 'true');
    await expect(page.getByRole('alert')).toHaveCount(0);
    assert.equal(await status.evaluate((node, previous) => node === previous, liveRegion), true);
    const mutations = await status.evaluateHandle(node => {
      let count = 0;
      const observer = new MutationObserver(records => { count += records.length; });
      observer.observe(node, { childList: true, characterData: true, subtree: true });
      return { observer, count: () => count };
    });
    try {
      const poll = await page.waitForResponse('**/api/v1/account/devices', { timeout: 9000 });
      assert.equal((await poll.json()).length, 0);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await mutations.evaluate(state => state.count()), 0);
      await expect(refresh).toBeFocused();
    } finally {
      await mutations.evaluate(state => state.observer.disconnect());
      await mutations.dispose();
    }
    deviceList = previousDevices;
  } finally {
    releaseDeviceRead();
    await liveRegion?.dispose();
  }
  await refresh.click();
  await expect(page.getByRole('table', { name: '我的设备' })).toContainText('192.168.1.10:21118');
  await expect(page.getByRole('table', { name: '我的设备' })).toContainText('office.example:21118');
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
  const devicesTab = page.getByRole('button', { name: '我的设备', exact: true });
  const sharingTab = page.getByRole('button', { name: '访问设置', exact: true });
  await sharingTab.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByText('正在读取授权…')).toHaveCount(0);
  grantsUnavailable = false;
  await page.getByRole('button', { name: '刷新', exact: true }).click();
  await expect(page.getByText('暂无授权。')).toBeVisible();
  const recipient = page.getByLabel('对方账号邮箱');
  const saveShare = page.getByRole('button', { name: '保存授权' });
  await recipient.fill('Bob@example.test');
  await expect(page.getByRole('checkbox', { name: /我的手机/ })).toHaveCount(0);
  const office = page.getByRole('checkbox', { name: /办公室电脑/ });
  await office.check();
  await expect(saveShare).toBeDisabled();
  await checkCredentialBoundary(page, recipient, saveShare, 'sharing recipient', maxEmail, 'd', () => office.check());
  await recipient.fill('bob@example.test');
  await office.check();
  let finishWrite, finishRead;
  grantWrite = new Promise(resolve => { finishWrite = resolve; });
  const pausedRead = new Promise(resolve => { finishRead = resolve; });
  await page.route('**/api/v1/account/grants', async route => {
    await pausedRead;
    await route.fulfill({ json: [] });
  }, { times: 1 });
  try {
    await saveShare.click();
    const refreshing = page.waitForRequest('**/api/v1/account/grants');
    await page.getByRole('button', { name: '刷新', exact: true }).click();
    const staleRead = await refreshing;
    const aborted = page.waitForEvent('requestfailed', request => request === staleRead);
    finishWrite();
    await aborted;
  } finally {
    finishWrite();
    finishRead();
  }
  const grant = page.getByRole('button', { name: '编辑 bob@example.test 的授权' });
  await expect(page.getByText('访问授权已保存。')).toBeVisible();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(grant).toBeVisible();
  await expect(office).toBeChecked();
  await devicesTab.click();
  await expect(page.getByRole('table', { name: '我的设备' })).toBeVisible();
  await expect(grant).toBeHidden();
  await sharingTab.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(grant).toBeVisible();
  await expect(page.getByText('访问授权已保存。')).toBeVisible();
  grantsUnavailable = false;
  await page.getByRole('button', { name: '刷新', exact: true }).click();
  await grant.click();
  await expect(page.getByRole('checkbox', { name: /备用电脑/ })).not.toBeChecked();
  const hostAccess = page.getByRole('checkbox', { name: /办公室电脑/ });
  await hostAccess.uncheck();
  anotherGrant = true;
  await devicesTab.click();
  await sharingTab.click();
  await expect(page.getByRole('button', { name: '编辑 carol@example.test 的授权' })).toBeVisible();
  await expect(hostAccess).not.toBeChecked();
  await page.getByRole('button', { name: '保存授权' }).click();
  await expect(page.getByText('访问授权已移除。')).toBeVisible();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(grant).toHaveCount(0);
  await expect(page.getByRole('button', { name: '编辑 carol@example.test 的授权' })).toBeVisible();
  anotherGrant = false;
  grantsUnavailable = false;
  await page.getByRole('button', { name: '刷新', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('暂无授权。')).toBeVisible();
  await office.check();
  await expect(saveShare).toBeEnabled();
  await devicesTab.click();
  await page.getByRole('button', { name: '退出登录' }).click();
  await expect(form.getByRole('button', { name: '账号登录' })).toBeVisible();
  assert.equal(session, false);
  await email.fill(anotherAccount.username);
  await password.fill('Testing-only-password!');
  await form.getByRole('button', { name: '账号登录' }).click();
  grantsUnavailable = true;
  await sharingTab.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(recipient).toHaveValue('');
  await expect(office).not.toBeChecked();
  await expect(page.getByText('访问授权已移除。')).toHaveCount(0);
}

async function adminScenario(page, url) {
  let devices = [host, controller, accountHost], operations = [], accessRevision = 0, allowed = [], diagnosisKey;
  let omitOwnership = true, inventoryUnavailable = false;
  let tasksUnavailable = true;
  let accessReload, lateCreation, rotationReload;
  const created = { ...host, id: 'new-host', name: '新电脑', diagnostics: null, capabilities: null, registered: false, pairing_pending: true, client_online: false, addresses: [], addresses_at_micros: null };
  const lateDevice = { ...created, id: 'late-host', name: '备用工作站' };
  const renamedHost = '办公室工作站';
  const access = () => ({ peer_ids: allowed, revision: accessRevision.toString(16).padStart(64, '0') });
  await page.route('**/api/v1/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/v1/auth/session') return route.fulfill({ json: admin });
    if (path === '/api/v1/auth/login') {
      assert.deepEqual(request.postDataJSON(), { username: 'renamed@example.test', password: 'Changed-admin-password!' });
      return route.fulfill({ json: { ...admin, username: 'renamed@example.test' } });
    }
    if (request.method() !== 'GET') assert.equal(request.headers()['x-csrf-token'], admin.csrf_token);
    if (path === '/api/v1/auth/logout') return route.fulfill({ status: 204 });
    if (path === '/api/v1/platform/administrators/self') {
      assert.deepEqual(request.postDataJSON(), {
        username: 'renamed@example.test', current_password: 'Current-admin-password!', new_password: 'Changed-admin-password!',
      });
      return route.fulfill({ status: 204 });
    }
    if (path === '/api/v1/rustdesk/devices') {
      if (request.method() === 'POST') {
        const device = lateCreation ? lateDevice : created;
        assert.deepEqual(request.postDataJSON(), { name: device.name, role: 'controlled', backend: 'rustdesk' });
        await lateCreation;
        devices = [...devices, device];
        inventoryUnavailable = device === created;
        return route.fulfill({ status: 201, json: { device, manager_id: 'manager', token: 'b'.repeat(36) } });
      }
      if (inventoryUnavailable) {
        await rotationReload;
        return route.fulfill(jsonError(503, 'unavailable'));
      }
      return route.fulfill({ json: omitOwnership ? [{ ...host, account_managed: undefined }] : devices });
    }
    if (path === `/api/v1/rustdesk/devices/${created.id}` && request.method() === 'DELETE') {
      assert.ok(devices.some(device => device.id === created.id));
      devices = devices.filter(device => device.id !== created.id);
      return route.fulfill({ status: 204 });
    }
    if (path === `/api/v1/rustdesk/devices/${host.id}` && request.method() === 'PATCH') {
      assert.deepEqual(request.postDataJSON(), { name: renamedHost });
      const device = { ...host, name: renamedHost };
      devices = devices.map(current => current.id === device.id ? device : current);
      inventoryUnavailable = true;
      return route.fulfill({ json: device });
    }
    if (path === `/api/v1/rustdesk/devices/${host.id}/authorization` && request.method() === 'PUT') {
      const { authorization_code } = request.postDataJSON();
      assert.ok(/^[a-z0-9]{36}$/.test(authorization_code), 'rotation sends a valid code');
      devices = devices.map(device => device.id === host.id ? {
        ...device, registered: false, pairing_pending: true, client_online: false,
        addresses: [], addresses_at_micros: null, diagnostics: null, capabilities: null, last_seen_at_micros: null,
      } : device);
      inventoryUnavailable = true;
      return route.fulfill({ json: { manager_id: 'manager', device_id: host.id, authorization_code } });
    }
    if (path.endsWith('/authorization')) return route.fulfill({ json: { manager_id: 'manager', device_id: created.id, authorization_code: 'b'.repeat(36) } });
    if (path.endsWith('/access')) {
      if (request.method() === 'PUT') {
        if (accessRevision === 1) {
          assert.deepEqual(request.postDataJSON(), { peer_ids: [], expected_revision: access().revision });
          accessRevision++;
          return route.fulfill(jsonError(409, 'access_revision_conflict'));
        }
        assert.deepEqual(request.postDataJSON(), { peer_ids: [controller.id], expected_revision: access().revision });
        allowed = [controller.id];
        accessRevision++;
      } else if (accessReload) {
        await accessReload;
      }
      return route.fulfill({ json: access() });
    }
    if (path.endsWith('/tasks')) {
      if (request.method() === 'GET') return route.fulfill(tasksUnavailable && path.endsWith('/host/tasks')
        ? jsonError(503, 'unavailable') : { json: operations.filter(item => path.endsWith(`/${item.device_id}/tasks`)) });
      const key = request.headers()['idempotency-key'];
      assert.ok(key);
      assert.deepEqual(request.postDataJSON(), { kind: 'read_diagnostics' });
      if (!diagnosisKey) {
        diagnosisKey = key;
        return route.fulfill(jsonError(503, 'unavailable'));
      }
      assert.equal(key, diagnosisKey);
      const operation = { operation_id: 'op_test', device_id: host.id, action: 'rustdesk.diagnostics.read', state: 'pending', created_at_server: '2026-11-29T12:00:00Z', result: null, reconciliation: null };
      operations = [operation];
      tasksUnavailable = true;
      return route.fulfill({ status: 202, json: operation });
    }
    throw new Error(`Unexpected admin API request ${path}`);
  });

  await page.goto(url);
  await expect(page.getByRole('alert')).toContainText('服务器返回了无法识别的数据');
  const loadingInventory = page.getByText('正在读取实例…', { exact: true });
  await expect(loadingInventory).toHaveCount(0);
  await expect(page.getByRole('link', { name: host.name })).toHaveCount(0);
  await page.goto(new URL('#details/' + host.id, url).href);
  await expect(page.getByRole('heading', { name: '实例详情' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('服务器返回了无法识别的数据');
  await expect(loadingInventory).toHaveCount(0);
  await page.getByRole('link', { name: '实例', exact: true }).click();
  omitOwnership = false;
  await page.getByRole('button', { name: '刷新', exact: true }).click();
  await page.getByRole('link', { name: accountHost.name }).click();
  await expect(page.getByRole('heading', { name: '账号设备凭据' })).toBeVisible();
  await expect(page.getByRole('button', { name: '撤销客户端凭据' })).toBeVisible();
  await expect(page.getByRole('button', { name: '重置实例密码' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '显示实例密码' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: '控制权限' })).toHaveCount(0);
  await page.getByRole('link', { name: '返回实例列表' }).click();
  const createTrigger = page.getByRole('button', { name: '新建实例', exact: true });
  await createTrigger.click();
  const createPanel = page.getByRole('region', { name: '新建实例' });
  await createPanel.getByRole('combobox', { name: '新实例角色' }).focus();
  await createPanel.getByRole('button', { name: '取消' }).evaluate(button => button.click());
  await expect(createPanel).toHaveCount(0);
  await createTrigger.click();
  await page.getByLabel('实例名称').fill(created.name);
  await page.getByRole('button', { name: '创建实例并生成密码' }).click();
  await expect(page.getByRole('heading', { name: '实例详情' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('操作失败，请检查服务器连接后重试');
  await expect(page.getByLabel('实例名称')).toHaveValue(created.name);
  await page.getByRole('button', { name: '显示实例密码' }).click();
  await expect(page.getByText('b'.repeat(36))).toBeVisible();
  await page.getByRole('button', { name: '隐藏实例密码' }).click();
  await expect(page.getByText('b'.repeat(36))).toHaveCount(0);
  await page.getByRole('link', { name: '实例', exact: true }).click();
  await expect(page.getByRole('link', { name: created.name })).toBeVisible();
  const inventory = page.getByRole('region', { name: '实例列表' });
  const names = inventory.getByRole('rowheader');
  const search = inventory.getByRole('searchbox', { name: '搜索实例' });
  const role = inventory.getByRole('combobox', { name: '筛选角色' });
  const allNames = [host.name, controller.name, accountHost.name, created.name];
  await expect(names).toHaveText(allNames);
  await search.fill('  ');
  await expect(names).toHaveText(allNames);
  await role.selectOption('controller');
  await expect(names).toHaveText([controller.name]);
  await search.fill('  AcCoUnT-HoSt  ');
  await expect(inventory.getByText('没有符合条件的实例。')).toBeVisible();
  await role.selectOption('all');
  await expect(names).toHaveText([accountHost.name]);
  await search.fill('  WINDOWS_X86_64  ');
  await expect(names).toHaveText(allNames.slice(0, 3));
  await search.fill(' 办公室电脑 ');
  await expect(names).toHaveText([host.name]);
  await search.fill('');
  await expect(names).toHaveText(allNames);
  await page.goto(new URL('#details/unlisted-fixture', url).href);
  await expect(page.getByRole('heading', { name: '实例详情' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('操作失败，请检查服务器连接后重试');
  await expect(page.getByText('实例不存在。', { exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: '实例', exact: true }).click();
  const newRow = inventory.getByRole('row', { name: new RegExp(created.name) });
  await newRow.getByRole('button', { name: '删除', exact: true }).click();
  const failedReload = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/v1/rustdesk/devices'
    && response.request().method() === 'GET' && response.status() === 503);
  await newRow.getByRole('button', { name: '确认删除' }).click();
  await failedReload;
  await expect(newRow).toHaveCount(0);
  await expect(names).toHaveText(allNames.slice(0, 3));
  await page.goto(new URL('#details/' + created.id, url).href);
  inventoryUnavailable = false;
  const renamedAccountHost = '账号设备当前名称';
  devices = devices.map(device => device.id === accountHost.id ? { ...device, name: renamedAccountHost } : device);
  await page.getByRole('button', { name: '刷新', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('实例不存在。')).toBeVisible();
  await expect(page.getByRole('button', { name: '显示实例密码' })).toHaveCount(0);
  await page.getByRole('link', { name: '实例', exact: true }).click();
  await expect(page.getByRole('link', { name: renamedAccountHost })).toBeVisible();
  const taskPanel = page.getByRole('region', { name: '诊断任务与结果' });
  const taskPath = /\/host\/tasks\?recent=50$/;
  let finishTaskRead;
  const stalledRead = new Promise(resolve => { finishTaskRead = resolve; });
  await page.route(taskPath, async route => {
    await stalledRead;
    await route.fulfill({ json: [] });
  }, { times: 1 });
  try {
    const started = page.waitForRequest(taskPath);
    await page.getByRole('link', { name: host.name }).click();
    const oldTaskRead = await started;
    await expect(taskPanel.getByText('正在读取任务…')).toBeVisible();
    const aborted = page.waitForEvent('requestfailed', { predicate: request => request === oldTaskRead, timeout: 5000 });
    await page.getByRole('button', { name: '刷新', exact: true }).click();
    await aborted;
  } finally {
    finishTaskRead();
  }
  await expect(taskPanel.getByRole('alert')).toBeVisible();
  await expect(taskPanel.getByText('正在读取任务…')).toHaveCount(0);
  tasksUnavailable = false;
  await page.getByRole('button', { name: '刷新', exact: true }).click();
  await expect(taskPanel.getByText('暂无诊断任务。')).toBeVisible();
  await expect(taskPanel.getByRole('alert')).toHaveCount(0);
  const peer = page.getByRole('checkbox', { name: controller.name });
  const saveAccess = page.getByRole('button', { name: '保存控制权限' });
  await peer.check();
  await saveAccess.click();
  await expect(page.getByText('控制权限已保存。')).toBeVisible();
  await peer.uncheck();
  await saveAccess.click();
  await expect(page.getByRole('alert')).toContainText('授权已发生变化');
  await expect(peer).not.toBeChecked();
  await expect(saveAccess).toBeDisabled();
  let finishReload;
  accessReload = new Promise(resolve => { finishReload = resolve; });
  try {
    await page.getByRole('button', { name: '重新读取授权' }).click();
    await expect(page.getByText('正在读取授权…')).toBeVisible();
    await expect(peer).toBeDisabled();
    await expect(saveAccess).toBeDisabled();
  } finally {
    finishReload();
  }
  await expect(peer).toBeChecked();
  await expect(saveAccess).toBeEnabled();
  const diagnose = page.getByRole('button', { name: '读取主机诊断' });
  const taskHistory = taskPanel.getByRole('table', { name: '最近 50 条任务记录' });
  await diagnose.click();
  await expect(taskPanel.getByRole('alert')).toBeVisible();
  await expect(taskHistory).toHaveCount(0);
  const failedTaskRefresh = page.waitForResponse(response => taskPath.test(response.url()) && response.status() === 503);
  await diagnose.click();
  await failedTaskRefresh;
  await expect(taskHistory).toContainText('排队中');
  await expect(taskPanel.getByRole('alert')).toBeVisible();
  operations = operations.map(item => ({ ...item, state: 'succeeded', result: { kind: 'diagnostics_read', snapshot: diagnostics } }));
  tasksUnavailable = false;
  await page.getByRole('button', { name: '刷新', exact: true }).click();
  await expect(taskHistory).toContainText('成功');
  await expect(taskHistory.getByRole('row')).toHaveCount(2);
  await expect(taskPanel.getByRole('alert')).toHaveCount(0);
  await page.getByRole('link', { name: '返回实例列表' }).click();
  await inventory.getByRole('link', { name: renamedAccountHost }).click();
  await expect(taskPanel.getByText('暂无诊断任务。')).toBeVisible();
  await expect(taskHistory).toHaveCount(0);
  await page.getByRole('link', { name: '返回实例列表' }).click();
  await inventory.getByRole('link', { name: host.name }).click();

  const basicInfo = page.getByRole('region', { name: '基本信息' });
  const instanceName = basicInfo.getByLabel('实例名称');
  const saveName = basicInfo.getByRole('button', { name: '保存名称' });
  await instanceName.fill(renamedHost);
  await saveName.click();
  await expect(page.getByRole('alert')).toContainText('操作失败，请检查服务器连接后重试');
  await expect(instanceName).toHaveValue(renamedHost);
  await expect(saveName).toBeDisabled();
  await page.getByRole('link', { name: '实例', exact: true }).click();
  await expect(inventory.getByRole('link', { name: renamedHost })).toBeVisible();
  const latestHostName = '办公室主机';
  devices = devices.map(device => device.id === host.id ? { ...device, name: latestHostName } : device);
  inventoryUnavailable = false;
  await page.getByRole('button', { name: '刷新', exact: true }).click();
  await expect(inventory.getByRole('link', { name: latestHostName })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  const priorQuery = '  办公室主机  ';
  await role.selectOption('controlled');
  await search.fill(priorQuery);
  await expect(names).toHaveText([latestHostName]);
  await inventory.getByRole('link', { name: latestHostName }).click();
  await expect(instanceName).toHaveValue(latestHostName);
  await page.goBack();
  await expect(page).toHaveURL(/#instances$/);
  await expect(role).toHaveValue('controlled');
  await expect(search).toHaveValue(priorQuery);
  await expect(names).toHaveText([latestHostName]);
  await page.goForward();
  await expect(page).toHaveURL(new URL(`#details/${host.id}`, url).href);
  await expect(instanceName).toHaveValue(latestHostName);
  const binding = page.getByRole('region', { name: '客户端绑定' });
  const showPassword = binding.getByRole('button', { name: '显示实例密码' });
  const hidePassword = binding.getByRole('button', { name: '隐藏实例密码' });
  await expect(binding.getByText('已绑定', { exact: true })).toBeVisible();
  await expect(showPassword).toBeDisabled();
  let finishRotationReload;
  rotationReload = new Promise(resolve => { finishRotationReload = resolve; });
  try {
    await binding.getByRole('button', { name: '重置实例密码', exact: true }).click();
    await binding.getByRole('button', { name: '确认重置实例密码', exact: true }).click();
    await expect(binding.getByRole('status').filter({ hasText: '新实例密码已生成。' })).toBeVisible();
    await expect(binding.getByText('等待绑定', { exact: true })).toBeVisible();
    await expect(hidePassword).toBeEnabled();
    await expect(basicInfo.getByText('待绑定', { exact: true })).toBeVisible();
    await expect(basicInfo.getByText('192.168.1.10:21118')).toHaveCount(0);
  } finally {
    finishRotationReload();
  }
  await expect(page.getByRole('alert')).toContainText('操作失败，请检查服务器连接后重试');
  await expect(binding.getByText('等待绑定', { exact: true })).toBeVisible();
  await expect(hidePassword).toBeEnabled();
  devices = devices.map(device => device.id === host.id ? { ...host, name: latestHostName } : device);
  inventoryUnavailable = false;
  await page.getByRole('button', { name: '刷新', exact: true }).click();
  await expect(binding.getByText('已绑定', { exact: true })).toBeVisible();
  await expect(showPassword).toBeDisabled();
  await expect(binding.getByText('实例密码', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('link', { name: '返回实例列表' }).click();
  await role.selectOption('all');
  await search.fill('');

  let finishLateCreation;
  lateCreation = new Promise(resolve => { finishLateCreation = resolve; });
  try {
    await createTrigger.click();
    await createPanel.getByLabel('实例名称').fill(lateDevice.name);
    const creating = page.waitForRequest(request =>
      new URL(request.url()).pathname === '/api/v1/rustdesk/devices' && request.method() === 'POST');
    await createPanel.getByRole('button', { name: '创建实例并生成密码' }).click();
    await creating;
    await page.getByRole('link', { name: '账号设置' }).click();
    await page.getByLabel('管理员邮箱').fill('draft@example.test');
    const refreshed = page.waitForResponse(async response =>
      new URL(response.url()).pathname === '/api/v1/rustdesk/devices'
      && response.request().method() === 'GET' && response.ok()
      && (await response.json()).some(device => device.id === lateDevice.id));
    finishLateCreation();
    await refreshed;
    await expect(page).toHaveURL(/#account$/);
    await expect(page.getByLabel('管理员邮箱')).toHaveValue('draft@example.test');
  } finally {
    finishLateCreation();
  }
  await page.getByRole('link', { name: '实例', exact: true }).click();
  await expect(page.getByRole('link', { name: lateDevice.name })).toBeVisible();
  await page.getByRole('link', { name: '账号设置' }).click();
  const email = page.getByLabel('管理员邮箱');
  const newPassword = page.getByLabel('新密码（可选）');
  const confirmPassword = page.getByLabel('确认新密码');
  const saveAccount = page.getByRole('button', { name: '保存账号设置' });
  await email.fill('Renamed@example.test');
  await page.getByLabel('当前密码').fill('Current-admin-password!');
  await expect(saveAccount).toBeDisabled();
  await email.fill('renamed@example.test');
  await expect(saveAccount).toBeEnabled();
  await newPassword.fill('Changed admin password!');
  await expect(saveAccount).toBeDisabled();
  await newPassword.fill('Changed-admin-password!');
  await expect(saveAccount).toBeDisabled();
  await confirmPassword.fill('Changed-admin-passw0rd!');
  await expect(saveAccount).toBeDisabled();
  await confirmPassword.fill('Changed-admin-password!');
  const currentPassword = page.getByLabel('当前密码');
  await checkCredentialBoundary(page, email, saveAccount, 'administrator email', maxEmail, 'd');
  await email.fill('renamed@example.test');
  await checkCredentialBoundary(page, currentPassword, saveAccount, 'administrator current password', maxPassword, 'Z');
  await currentPassword.fill('Current-admin-password!');
  await checkCredentialBoundary(page, newPassword, saveAccount, 'administrator new password', maxPassword, 'Z',
    () => confirmPassword.fill(maxPassword));
  await newPassword.fill('Changed-admin-password!');
  await confirmPassword.fill('Changed-admin-password!');
  await saveAccount.click();

  await page.getByRole('button', { name: '管理员登录', exact: true }).click();
  const form = page.locator('form');
  const login = form.getByRole('button', { name: '管理员登录' });
  await form.getByLabel('账号邮箱').fill('Renamed@example.test');
  await form.getByLabel('密码').fill('Changed-admin-password!');
  await expect(login).toBeDisabled();
  await form.getByLabel('账号邮箱').fill('renamed@example.test');
  await login.click();
  await expect(page.getByText('renamed@example.test', { exact: true })).toBeVisible();
  await role.selectOption('controlled');
  await search.fill(lateDevice.name);
  await expect(names).toHaveText([lateDevice.name]);
  await page.getByRole('button', { name: '退出登录' }).click();
  await page.getByRole('button', { name: '管理员登录', exact: true }).click();
  await form.getByLabel('账号邮箱').fill('renamed@example.test');
  await form.getByLabel('密码').fill('Changed-admin-password!');
  await login.click();
  await expect(role).toHaveValue('all');
  await expect(search).toHaveValue('');
}

async function longListScrollScenario(page, url) {
  await page.setViewportSize({ width: 1000, height: 640 });
  const hosts = Array.from({ length: 60 }, (_, index) => ({
    ...host, id: `fixture-host-${index + 1}`, name: `机房主机 ${String(index + 1).padStart(2, '0')}`,
  }));
  const controllers = Array.from({ length: 12 }, (_, index) => ({
    ...controller, id: `fixture-controller-${index + 1}`, name: `控制端 ${index + 1}`,
  }));
  let inventory = [...hosts, ...controllers];
  await page.route('**/api/v1/**', async route => {
    assert.equal(route.request().method(), 'GET');
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/auth/session') return route.fulfill({ json: admin });
    if (path === '/api/v1/rustdesk/devices') return route.fulfill({ json: inventory });
    if (path.endsWith('/access')) return route.fulfill({ json: { peer_ids: [], revision: '0'.repeat(64) } });
    if (path.endsWith('/tasks')) return route.fulfill({ json: [] });
    throw new Error(`Unexpected long-list read ${path}`);
  });
  await page.goto(new URL('#instances', url).href);
  const list = page.getByRole('region', { name: '实例列表' });
  await list.getByRole('searchbox', { name: '搜索实例' }).fill('机房主机');
  await list.getByLabel('筛选角色').selectOption('controlled');
  const device = hosts[42];
  const detailLink = list.getByRole('link', { name: device.name, exact: true });
  await detailLink.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  assert.ok(before > 1000, 'fixture needs a long list');
  await detailLink.press('Enter');
  const detailsHeading = page.getByRole('heading', { name: '实例详情' });
  const name = page.getByLabel('实例名称');
  await expect(name).toHaveValue(device.name);
  await expect(detailsHeading).toBeInViewport();
  await page.evaluate(() => window.scrollTo(0, 300));
  const detailScroll = await page.evaluate(() => window.scrollY);
  assert.ok(detailScroll > 0, 'fixture needs scrollable details');
  const movedName = `${device.name} 已更新`;
  inventory = inventory.map(item => item.id === device.id ? { ...item, name: movedName } : item);
  await expect(name).toHaveValue(movedName, { timeout: 9000 });
  assert.equal(await page.evaluate(() => window.scrollY), detailScroll);
  const renamedLink = list.getByRole('link', { name: movedName, exact: true });
  await page.goBack();
  await expect(renamedLink).toBeInViewport();
  await expect(renamedLink).toBeFocused();
  await page.keyboard.press('Tab');
  const row = list.getByRole('row', { name: new RegExp(movedName) });
  await expect(row.getByRole('button', { name: '删除', exact: true })).toBeFocused();
  await page.goForward();
  await expect(name).toHaveValue(movedName);
  await page.getByRole('link', { name: '返回实例列表' }).press('Enter');
  await expect(renamedLink).toBeInViewport();
  await expect(renamedLink).toBeFocused();
  await renamedLink.click();
  await expect(name).toHaveValue(movedName);
  await page.getByRole('link', { name: '返回实例列表' }).click();
  await expect(renamedLink).not.toBeFocused();
  await renamedLink.click();
  await page.getByRole('button', { name: '新建实例', exact: true }).click();
  await expect(page.getByRole('heading', { name: '新建实例', exact: true })).toBeInViewport();
}

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
try {
  const url = server.resolvedUrls.local[0];
  const externalBrowser = process.env.HANDY_DESK_SERVER_TEST_CHROMIUM;
  for (const engine of externalBrowser ? [chromium] : [chromium, firefox]) {
    const browser = await engine.launch(externalBrowser ? { executablePath: externalBrowser } : {});
    try {
      for (const scenario of [accountScenario, adminScenario, longListScrollScenario]) {
        const page = await browser.newPage({ locale: 'zh-CN' });
        const pageErrors = [];
        page.on('pageerror', error => pageErrors.push(error.message));
        try {
          await scenario(page, url);
          assert.deepEqual(pageErrors, []);
        } finally {
          await page.close();
        }
      }
      console.log(`${engine.name()}: account sharing and administrator workflows passed`);
    } finally {
      await browser.close();
    }
  }
  assert.deepEqual(credentialBoundaryFailures, [], 'credential text-insertion boundaries');
} finally {
  await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
}
