// A tiny ACP agent for tests: speaks newline-delimited JSON-RPC on stdin and stdout.
// FAKE_MODE: ok (default) | silent | banner | exit | env
// With OPENCLAW_FAKE_MODELS=1 it offers the model `big` (specs/acp-model-choice): only a runner that passes OPENCLAW_*
// variables on sees it, so one agent command answers differently for `acp` and `openclaw` in one chain.
import { createInterface } from 'node:readline';

const mode = process.env.FAKE_MODE ?? 'ok';
const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);

if (mode === 'banner') {
  process.stdout.write('Welcome to the fake agent v1\n');
}
if (mode === 'exit') {
  process.stderr.write('fake agent: cannot start\n');
  process.exit(3);
}

const models = (current) => ({
  id: 'model',
  name: 'Model',
  category: 'model',
  type: 'select',
  currentValue: current,
  options: [
    { value: 'small', name: 'Small' },
    { value: 'big', name: 'Big' },
  ],
});

createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line);
  switch (message.method) {
    case 'initialize':
      send({ id: message.id, result: { protocolVersion: 1, agentCapabilities: {} } });
      break;
    case 'session/new':
      send({
        id: message.id,
        result:
          process.env.OPENCLAW_FAKE_MODELS === '1'
            ? { sessionId: 'fx', configOptions: [models('small')] }
            : { sessionId: 'fx' },
      });
      break;
    case 'session/set_config_option':
      send({ id: message.id, result: { configOptions: [models(message.params.value)] } });
      break;
    case 'session/prompt': {
      if (mode === 'silent') {
        break;
      }
      const text =
        mode === 'env'
          ? JSON.stringify(Object.keys(process.env).sort())
          : `pong:${message.params.prompt[0].text}`;
      send({
        method: 'session/update',
        params: {
          sessionId: 'fx',
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } },
        },
      });
      send({ id: message.id, result: { stopReason: 'end_turn' } });
      break;
    }
    default:
      break;
  }
});
