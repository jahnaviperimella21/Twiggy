import { Router } from 'express';
import {
  clearChatHistory,
  getActiveProvider,
  getChatHistory,
  runGenieAgent,
  type AgentEvent,
} from '../agent.js';
import { type AuthedRequest, requireAuth } from '../auth.js';

export const chatRouter = Router();

chatRouter.get('/chat/provider', (_req, res) => {
  const p = getActiveProvider();
  res.json({ kind: p.kind, model: p.model, live_llm: p.kind !== 'deterministic' });
});

chatRouter.get('/chat/history', requireAuth, (req: AuthedRequest, res) => {
  res.json({ messages: getChatHistory(req.user!.id, 40) });
});

chatRouter.delete('/chat/history', requireAuth, (req: AuthedRequest, res) => {
  clearChatHistory(req.user!.id);
  res.json({ ok: true });
});

/**
 * G1: Streaming Genie chat endpoint (Server-Sent Events).
 * Streams: status, trace (MCP tool call), cart, confirmation, order, token, done.
 * Pass Accept: application/json or ?stream=0 for a non-streaming JSON response (handy for automated scripts).
 */
chatRouter.post('/chat', requireAuth, async (req: AuthedRequest, res) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message) {
    res.status(400).json({ error: 'EMPTY_MESSAGE', message: 'message is required.' });
    return;
  }

  const wantJson = req.query.stream === '0' || req.headers['x-stream'] === 'false';
  if (wantJson) {
    try {
      const result = await runGenieAgent(req.user!, message, {
        persist: req.body?.persist !== false,
        streamDelayMs: 0,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: 'AGENT_ERROR',
        message: err instanceof Error ? err.message : 'Agent error',
      });
    }
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let closed = false;
  req.on('close', () => {
    closed = true;
  });

  const emit = (ev: AgentEvent) => {
    if (closed) return;
    res.write(`event: ${ev.type}\ndata: ${JSON.stringify(ev.data)}\n\n`);
  };

  try {
    await runGenieAgent(req.user!, message, {
      emit,
      persist: req.body?.persist !== false,
      streamDelayMs: 12,
    });
  } catch (err) {
    emit({
      type: 'token',
      data: `Sorry, something went wrong: ${err instanceof Error ? err.message : 'unknown error'}`,
    });
    emit({ type: 'done', data: { error: true } });
  } finally {
    if (!closed) res.end();
  }
});
