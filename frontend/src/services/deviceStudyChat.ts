import type { Message } from '../types';

interface PromptSession {
  prompt(input: string): Promise<string>;
  destroy(): void;
}
type Prompt = { role: 'system' | 'assistant' | 'user'; content: string };
interface DeviceModel {
  availability(): Promise<string>;
  create(options: {
    initialPrompts: Prompt[];
    expectedOutputs: { type: 'text'; languages: string[] }[];
  }): Promise<PromptSession>;
}
const deviceModel = () => (globalThis as typeof globalThis & { LanguageModel?: DeviceModel }).LanguageModel;

export async function hasDeviceStudyChat(): Promise<boolean> {
  try {
    return (await deviceModel()?.availability()) === 'available';
  } catch {
    return false;
  }
}

export async function answerStudyQuestion(question: string, history: Message[]): Promise<string> {
  const model = deviceModel();
  if (!model || !(await hasDeviceStudyChat())) {
    throw new Error(
      'General study chat needs an installed on-device language model. Add a document or try the sample to ask a source-backed question on this device.',
    );
  }
  const instructions: Prompt = {
    role: 'system',
    content:
      'You are a study partner. Answer the student’s question briefly and accurately. Use an example or ask one clarifying question when it helps. You have not been given the student’s documents. Do not invent citations or claim you consulted a source.',
  };
  const context = history.slice(-4).map((m) => ({ role: m.role, content: m.content.slice(0, 500) }));
  const session = await model.create({
    initialPrompts: [instructions, ...context],
    expectedOutputs: [{ type: 'text', languages: ['en'] }],
  });
  try {
    return 'General study chat · on-device\n\n' + (await session.prompt(question)).trim().slice(0, 3500);
  } finally {
    session.destroy();
  }
}
