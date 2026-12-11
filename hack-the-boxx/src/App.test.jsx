import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import AuthScreen from './AuthScreen.jsx';

const challengeFixture = [
  { id: 1, name: 'LegacyOS', ip: '192.168.1.15', difficulty: 'Easy', points: 20, os: 'Windows', status: 'Stopped', captured: false, desc: 'Legacy target' },
  { id: 2, name: 'InjectPHP', ip: '192.168.1.10', difficulty: 'Medium', points: 40, os: 'Linux', status: 'Running', captured: false, desc: 'PHP target' },
  { id: 3, name: 'CapLog', ip: '192.168.1.89', difficulty: 'Hard', points: 80, os: 'Linux', status: 'Stopped', captured: false, desc: 'Java target' },
];

function response(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function setupAuthenticatedApp() {
  const user = userEvent.setup();
  let challenges = challengeFixture.map(challenge => ({ ...challenge }));
  let points = 0;
  let captures = [];
  global.fetch = vi.fn(async (url, options = {}) => {
    if (url === '/api/auth/me') return response({ user: { id: 7, email: 'analyst@example.test' } });
    if (url === '/api/challenges') return response({ challenges });
    if (url === '/api/profile/summary') return response({ points, captures });
    if (url === '/api/challenges/1/status') {
      const { status } = JSON.parse(options.body);
      challenges = challenges.map(challenge => challenge.id === 1 ? { ...challenge, status } : challenge);
      return response({ challenge: challenges[0] });
    }
    if (url === '/api/challenges/1/submit') {
      if (challenges[0].status !== 'Running') return response({ error: 'Start the challenge before submitting a flag.' }, 409);
      if (JSON.parse(options.body).flag !== 'HTB{ms08_067_is_classic}') return response({ error: 'Flag did not match.' }, 422);
      points += 20;
      captures = [{ challenge_id: 1, points: 20, captured_at: '2026-01-01' }];
      challenges = challenges.map(challenge => challenge.id === 1 ? { ...challenge, captured: true } : challenge);
      return response({ captured: true, challengeId: 1, awarded: 20, points });
    }
    if (url === '/api/auth/logout') return response({}, 204);
    return response({ error: `Unexpected request: ${url}` }, 404);
  });
  render(<App />);
  return { user, challenges: () => challenges };
}

describe('authentication and workspace', () => {
  beforeEach(() => {
    global.fetch = vi.fn();
    URL.createObjectURL = vi.fn(() => 'blob:progress');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('offers registration and sends new credentials to the registration endpoint', async () => {
    const user = userEvent.setup();
    const onAuthenticated = vi.fn();
    global.fetch.mockResolvedValue(response({ user: { id: 1, email: 'new@example.test' } }, 201));
    render(<AuthScreen onAuthenticated={onAuthenticated} />);

    await user.click(screen.getByRole('button', { name: 'Create an account' }));
    expect(screen.getByLabelText('Password')).toHaveAttribute('minLength', '12');
    await user.type(screen.getByLabelText('Email'), 'new@example.test');
    await user.type(screen.getByLabelText('Password'), 'safe-password-123');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledWith({ id: 1, email: 'new@example.test' }));
    expect(global.fetch).toHaveBeenCalledWith('/api/auth/register', expect.objectContaining({ method: 'POST' }));
  });

  it('loads account progress and makes each navigation section selectable', async () => {
    const { user } = setupAuthenticatedApp();
    await screen.findByText('Target: LegacyOS');
    expect(screen.getByText('analyst@example.test')).toBeInTheDocument();

    for (const section of ['Dashboard', 'Reports', 'Library', 'Alerts', 'Networking', 'Coding', 'Linux Lab', 'Cloud', 'Database', 'Admin']) {
      const tab = screen.getByRole('button', { name: section });
      await user.click(tab);
      expect(tab).toHaveAttribute('aria-pressed', 'true');
    }
    expect(global.fetch).toHaveBeenCalledWith('/api/profile/summary', expect.anything());
  });

  it('filters challenges and persists target start and flag capture', async () => {
    const { user, challenges } = setupAuthenticatedApp();
    await screen.findByText('Target: LegacyOS');
    await user.click(screen.getByRole('button', { name: 'Linux Lab' }));
    await user.type(screen.getByRole('textbox', { name: 'Search challenges' }), 'caplog');
    expect(screen.getByRole('button', { name: 'CapLog' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'LegacyOS' })).not.toBeInTheDocument();
    await user.clear(screen.getByRole('textbox', { name: 'Search challenges' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by difficulty' }), 'Easy');
    expect(screen.getByRole('button', { name: 'LegacyOS' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Deploy Target' }));
    await waitFor(() => expect(challenges()[0].status).toBe('Running'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Flag submission' }), { target: { value: 'HTB{ms08_067_is_classic}' } });
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    await screen.findByText(/Challenge captured/);
    expect(challenges()[0].captured).toBe(true);
    expect(screen.getByText('SCORE: 20 PTS')).toBeInTheDocument();
  });

  it('connects the library to the sandbox terminal and supports workspace commands', async () => {
    const { user } = setupAuthenticatedApp();
    await screen.findByText('Target: LegacyOS');
    await user.click(screen.getByRole('button', { name: 'Library' }));
    await user.click(screen.getByRole('button', { name: /Nmap Probes/ }));
    const codingTab = screen.getByRole('button', { name: 'Coding' });
    await waitFor(() => expect(codingTab).toHaveAttribute('aria-pressed', 'true'));
    const terminal = screen.getByRole('textbox', { name: 'Sandbox terminal command' });
    expect(terminal).toHaveValue('nmap -sV 192.168.1.10');

    await user.clear(terminal);
    await user.type(terminal, 'help{Enter}');
    expect(await screen.findByText(/Available tools: nmap/)).toBeInTheDocument();
    const proofFile = screen.getByRole('button', { name: /proof.txt/ });
    await user.click(proofFile);
    await user.clear(terminal);
    await user.type(terminal, 'cat proof.txt{Enter}');
    expect(await screen.findByText('HTB{terminal_root_access_acquired}')).toBeInTheDocument();
  });

  it('exports a report and completes the compliance audit workflow', async () => {
    const { user } = setupAuthenticatedApp();
    await screen.findByText('Target: LegacyOS');
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));

    await user.click(screen.getByRole('button', { name: 'Admin' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Target Regulatory Act' }), 'cmca_2018');
    await user.click(screen.getByRole('button', { name: 'Execute Legal Audit' }));
    expect(await screen.findByText(/Framework Parameters Cleared/)).toBeInTheDocument();
  });

  it('destroys the session when signing out', async () => {
    const { user } = setupAuthenticatedApp();
    await screen.findByText('Target: LegacyOS');
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledWith('/api/auth/logout', expect.objectContaining({ method: 'POST' }));
  });
});

