const modeling = document.querySelector('.ai-modeling');
const chat = modeling.querySelector('.ai-chat');
const welcome = chat.firstElementChild;
const form = modeling.querySelector('.ai-composer');
const input = form.querySelector('textarea');
const send = form.querySelector('.ai-send');
const clear = form.querySelector('.ai-clear');
const status = form.querySelector('.ai-status');
const endpoint = modeling.dataset.endpoint;
let history = [];

function addMessage(role, content) {
    const message = document.createElement('p');
    message.className = 'ai-message';
    if (role === 'user') message.classList.add('ai-message-user');
    const label = document.createElement('strong');
    label.textContent = role === 'user' ? 'You' : 'AI Modeling';
    message.append(label, document.createTextNode('\n' + content));
    chat.append(message);
    chat.scrollTop = chat.scrollHeight;
    return message;
}

clear.addEventListener('click', () => {
    history = [];
    window.MathJax?.typesetClear?.([chat]);
    chat.replaceChildren(welcome);
    status.textContent = '';
    input.value = '';
    input.focus();
});

form.addEventListener('submit', async event => {
    event.preventDefault();
    const content = input.value.trim();
    if (send.disabled || !content) return;
    if (!endpoint) {
        status.textContent = 'The AI modeling endpoint has not been configured.';
        return;
    }

    const messages = [...history.slice(-8), { role: 'user', content }];
    const pending = addMessage('user', content);
    input.value = '';
    input.readOnly = true;
    send.disabled = true;
    clear.disabled = true;
    status.textContent = 'Generating model…';

    const unavailable = 'The modeling service is unavailable. Please try again later.';
    try {
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ messages }),
            signal: AbortSignal.timeout(45000)
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || typeof result?.reply !== 'string') {
            status.textContent = result?.error || unavailable;
            pending.remove();
            input.value = content;
            return;
        }

        history = [...messages, { role: 'assistant', content: result.reply }];
        const reply = addMessage('assistant', result.reply);
        status.textContent = '';
        const mathJax = window.MathJax;
        try {
            await mathJax?.startup?.promise;
            await mathJax?.typesetPromise?.([reply]);
        } catch (error) {
            console.warn('Could not render the reply formulas.', error);
        }
        chat.scrollTop = chat.scrollHeight;
    } catch {
        pending.remove();
        input.value = content;
        status.textContent = unavailable;
    } finally {
        input.readOnly = false;
        send.disabled = false;
        clear.disabled = false;
    }
});
