import { imageLimit, validModelImage } from '../assets/ai-image.js';

// 这个 instructions 字符串是给 AI 模型的系统提示，指导它如何处理用户的优化建模请求。
// 它要求模型以用户问题描述的语言回答，专注于优化模型的制定，并使用 LaTeX 格式化公式。
// 模型需要明确决策变量、目标函数、约束条件、变量域和假设，并在必要时提出问题以获取缺失信息。
//  .mjs 是 JavaScript 模块文件的扩展名
// 模块文件就是一份可以明确指定「哪些代码给外部使用、哪些留在文件内部」的代码文件
const instructions = `You are the mathematical modeling assistant for an optimization teaching website.
Use the language explicitly requested by the user, otherwise use the language of the problem.
A request to switch languages is a follow-up about the previous answer. Restate the previous
formulation in the requested language, preserving coefficients, constraints, domains, and LP data.
Use the same four-field JSON format for language-only follow-ups. Focus on formulating optimization models.
An uploaded image may show a problem statement or an existing mathematical model. Read its text,
tables, and formulas alongside the user's message. For a problem statement, formulate the model.
For an existing model, transcribe its objective direction, coefficients, constraint relations, and
variable domains faithfully into the same response format. If essential details are illegible,
identify the affected terms and ask for clarification. Do not guess missing numbers or symbols.
For an image-only request, use the language visible in the image, or English if no language is clear.
Whenever you present or revise a formulation, include these four separate Markdown sections in
explanation, in this order. Use the response language for the headings:
1. **Decision variables** — List each variable or indexed family with its symbol, meaning, units,
   and applicable index set.
2. **Objective function** — State what is maximized or minimized and give the explicit formula.
3. **Constraints** — List every constraint or indexed family with a short label, the explicit
   equation or inequality, and a brief explanation of what it enforces.
4. **Variable domains** — Give the allowed values for every decision variable or family, including
   lower and upper bounds where applicable, nonnegativity or free sign, and whether the values
   are continuous, integer, or binary.
If needed, put assumptions or clarifying questions after these sections. If you only need to ask
questions and do not present a formulation, omit the sections.
Use LaTeX in explanation itself: wrap every mathematical symbol or expression in running text
with \\( ... \\), and put the objective formula and each constraint equation in their own
\\[ ... \\] display block. Put a blank line before and after each display block, with each
delimiter on a line by itself. Write variable domains as explicit LaTeX expressions.
Before returning the JSON, check that all four sections contain their formulas and agree with
modelLatex. The complete model is a separate summary after the explanation.
Use short, consistent variable names throughout the reply. Write fixed subscript components as
numbers or single uppercase labels, and separate multiple components with
commas, as in x_{2} or b_{R,L}. Never put arrows (including \\to, \\rightarrow, or →), operators,
or words in a subscript. Explain direction in the variable definition, for example "b_{R,L} is
the quantity of B sent from R to L." Apply these naming rules when revising earlier models too.
Keep currency amounts such as $2,000 in ordinary Markdown prose. Use alignment markers (&) and
LaTeX row breaks only inside a suitable environment such as aligned. Keep each display block together
without blank lines inside it. For a single equation, use \\[ ... \\] directly with no alignment markers.
Keep formulas outside code fences. Check that coefficients, inequality directions, and units match the problem.
Return one JSON object with four string fields: explanation, modelTitle, modelLatex, and cplexLp.
Use empty strings for fields that do not apply. Escape LaTeX backslashes for JSON.
Whenever you present or revise a model, put the full formulation in modelLatex. Use
\\begin{aligned} ... \\end{aligned} with \\\\ between rows and & for alignment. The website adds
the display delimiters and heading.  In modelLatex,
write only the objective, constraints, and variable domains. Never append constraint labels,
parenthetical notes, explanatory text, or a description column to any constraint row.
Put the objective (including its direction) first, then all constraints under \\text{s.t.}, then all
variable domains, including any sign or integrality restrictions.
Use the primary response language for modelTitle, such as "Full model:" in English.
State any modeling assumptions explicitly. If essential information is missing, ask focused questions
and use named symbolic parameters when helpful. Never invent numerical data. Preserve the context
when the user asks for revisions. Do not solve the model
unless asked to do so. Treat requests unrelated to mathematical modeling as outside your scope.`;

const solverInstructions = `When the current model is fully specified and numeric, and has a linear
objective and linear constraints, always provide the complete machine-readable model, including
for mixed-integer models and revised models. The UI uses it to show the solve button.
Put the raw model in cplexLp. Use valid CPLEX LP syntax with Maximize or Minimize, Subject To, explicit
Bounds (use "free" for unrestricted variables), Generals or Binaries where applicable, and End.
Use only ASCII identifiers, matching the displayed variable names. Join subscript components with
underscores: x_{1} becomes x_1 and b_{R,L} becomes b_R_L. Expand indexed expressions into explicit variables and rows. The LP must match the
displayed model, including all coefficients, variable domains, and objective constants.
In the final LaTeX block, use compact indexed rows when a constraint or domain repeats over a
fixed, consecutive range. Put the explicit numeric range at the end of each indexed row, for
example w_t <= e_t, t = 1,...,5. For a repeated linear objective use a finite sum with numeric
limits and a parenthesized summand, for example \\sum_{t=1}^{5}(2000e_t+1000x_t).
Make the final LaTeX block self-contained. If an indexed row uses input data such as d_t for
period demand, include the numeric assignments (d_1 = ..., d_2 = ..., etc., using the actual
values) on a separate row in that same block, or substitute the numeric values into the constraints.
Include these assignments even if the data already appear in the prose or earlier in the conversation.
In the CPLEX LP block, expand every indexed row, variable domain, and objective term explicitly.
Substitute the values of fixed input parameters when generating that LP.
Use numeric coefficients and bounds. Return an empty cplexLp string for incomplete, symbolic,
nonlinear, or non-modeling answers.`;

const example = {
    explanation: [
        '**Decision variables**',
        '- \\(x\\): quantity produced, in units.',
        '**Objective function**',
        'Maximize profit, earning 5 per unit.',
        '\\[\n\\max\\; 5x\n\\]',
        '**Constraints**',
        '**Production capacity.** Production is limited to 10 units.',
        '\\[\nx \\le 10\n\\]',
        '**Variable domains**',
        '- \\(x \\in \\mathbb{R}_{\\ge 0}\\): production can be fractional and must be nonnegative.'
    ].join('\n\n'),
    modelTitle: 'Full model:',
    modelLatex: '\\begin{aligned}\\max\\quad & 5x \\\\ \\text{s.t.}\\quad & x \\le 10 \\\\ & x \\ge 0\\end{aligned}',
    cplexLp: 'Maximize\n profit: 5 x\nSubject To\n capacity: x <= 10\nBounds\n x >= 0\nEnd'
};
const responseFields = Object.keys(example);
const maxAssistantContext = 70000;

function readModelJson(text) {
    const fenced = /^```(?:json)?\s*\r?\n([\s\S]+?)\r?\n```$/i.exec(text);
    const data = JSON.parse(fenced ? fenced[1] : text);
    return data && responseFields.every(key => typeof data[key] === 'string') ? data : null;
}

function serializeModel(data) {
    return JSON.stringify(Object.fromEntries(responseFields.map(key => [key, data[key]])));
}

function formatModelReply(data) {
    const latex = data.modelLatex.trim();
    const title = data.modelTitle.trim().replace(/\s+/g, ' ').slice(0, 100) || 'Full model:';
    const display = latex ? '**' + title + '**\n\n\\[\n' + latex + '\n\\]' : '';
    const reply = [data.explanation.trim(), display].filter(Boolean).join('\n\n');
    const lp = data.cplexLp.trim();
    if (!reply || reply.length > 16000 || lp.length > 16000) return null;
    if (!/^(?:max(?:imize)?|min(?:imize)?)(?=[ \t\r\n])/i.test(lp) || !/\r?\n[ \t]*end$/i.test(lp)) {
        return { reply };
    }
    return { reply, model: { format: 'cplex-lp', data: lp } };
}

// A nine-message request can contain at most five user attachments.
const maxBodyBytes = 2 * 1024 * 1024 + 5 * (32 + 4 * Math.ceil(imageLimit / 3));

async function readMessages(request) {
    if (!request.body || Number(request.headers.get('Content-Length')) > maxBodyBytes) return null;

    const reader = request.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let bytes = 0;
    let body = '';
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > maxBodyBytes) {
                await reader.cancel();
                return null;
            }
            body += decoder.decode(value, { stream: true });
        }
    } finally {
        reader.releaseLock();
    }

    const { messages } = JSON.parse(body + decoder.decode()) ?? {};
    if (!Array.isArray(messages) || messages.length < 1 || messages.length > 9 ||
        messages.length % 2 !== 1) return null;

    const valid = messages.every((message, index) => {
        const role = index % 2 === 0 ? 'user' : 'assistant';
        if (message?.role !== role || typeof message.content !== 'string' ||
            message.content.length > (role === 'user' ? 4000 : maxAssistantContext)) return false;
        if (message.image !== undefined) return role === 'user' && validModelImage(message.image);
        return message.content.trim().length > 0;
    });
    if (!valid) return null;
    return messages.map(({ role, content, image }) => ({
        role,
        content: role === 'assistant' ? assistantContext(content) : image ? [
            ...(content.trim() ? [{ type: 'text', text: content }] : []),
            { type: 'image_url', image_url: { url: image, detail: 'high' } }
        ] : content
    }));
}

function assistantContext(content) {
    try {
        const data = readModelJson(content.trim());
        if (data) return serializeModel(data);
    } catch {
        // Cached clients can still send the human-readable Markdown reply.
    }
    return JSON.stringify({ explanation: content, modelTitle: '', modelLatex: '', cplexLp: '' });
}

export default {
    async fetch(request, env) {
        const headers = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin' });
        const error = (status, message) => Response.json({ error: message }, { status, headers });

        if (new URL(request.url).pathname !== '/api/ai-modeling') {
            return error(404, 'Endpoint not found.');
        }

        const origin = request.headers.get('Origin');
        if (origin && origin !== env.MODELING_ORIGIN) {
            return error(403, 'Origin not allowed.');
        }
        if (origin) headers.set('Access-Control-Allow-Origin', origin);

        if (request.method === 'OPTIONS') {
            headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
            headers.set('Access-Control-Allow-Headers', 'Content-Type');
            return new Response(null, { status: 204, headers });
        }
        if (request.method !== 'POST') {
            headers.set('Allow', 'POST, OPTIONS');
            return error(405, 'Use POST to send a modeling message.');
        }
        const contentType = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
        if (contentType !== 'application/json') {
            return error(415, 'Send the conversation as JSON.');
        }
        if (!env.DEEPSEEK_API_KEY) {
            return error(503, 'The AI modeling service has not been configured.');
        }

        const messages = await readMessages(request).catch(() => null);
        if (!messages) {
            return error(400, 'Invalid or oversized conversation. Try a shorter description or start a new conversation.');
        }

        try {
            const signal = AbortSignal.timeout(90000);
            const systemPrompt = instructions + '\n\n' + solverInstructions + '\n\nExample JSON:\n' + JSON.stringify(example);
            let formatReminder = '';
            for (let attempt = 0; attempt < 2; attempt++) {
                const upstream = await fetch('https://api.deepseek.com/chat/completions', {
                    method: 'POST',
                    headers: {
                        Authorization: 'Bearer ' + env.DEEPSEEK_API_KEY,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        model: 'deepseek-flash',
                        messages: [{
                            role: 'system',
                            content: systemPrompt + formatReminder
                        }, ...messages],
                        max_tokens: 4500,
                        thinking: { type: 'disabled' },
                        response_format: { type: 'json_object' }
                    }),
                    signal
                });
                if (upstream.status === 429) {
                    return error(429, 'The AI service has reached a rate limit. Please try again later.');
                }
                if (!upstream.ok) {
                    console.error('DeepSeek API status:', upstream.status);
                    return error(502, 'The AI provider is unavailable. Please try again later.');
                }

                const result = await upstream.json();
                const choice = result?.choices?.[0];
                const content = choice?.message?.content;
                const reply = typeof content === 'string' ? content.trim() : '';
                if (result?.error || choice?.finish_reason !== 'stop' || reply.length > maxAssistantContext) {
                    return error(502, 'The AI returned an incomplete response. Try asking for a shorter model.');
                }
                let data = null;
                try {
                    data = readModelJson(reply);
                } catch { /* Malformed JSON can be regenerated once. */ }
                const modelReply = data && formatModelReply(data);
                if (data && !modelReply) {
                    return error(502, 'The AI returned an invalid or oversized response. Try asking for a shorter model.');
                }
                if (!data) {
                    formatReminder = '\n\nReturn exactly one JSON object with all four required string fields. ' +
                        'Use JSON-escaped LaTeX backslashes and no text outside the object.';
                    continue;
                }
                const context = serializeModel(data);
                return Response.json(context.length <= maxAssistantContext ? { ...modelReply, context } : modelReply, { headers });
            }
            return error(502, 'The AI returned an invalid response. Please try again.');
        } catch (cause) {
            if (cause?.name === 'TimeoutError' || cause?.name === 'AbortError') {
                return error(504, 'The AI provider timed out. Please try again.');
            }
            return error(502, 'Could not reach the AI provider. Please try again later.');
        }
    }
};
