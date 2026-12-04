describe('Chat AI thinking indicator', () => {
  const gladysMessage = extra => ({
    id: `${Math.random()}`,
    sender_id: null,
    created_at: new Date().toISOString(),
    message_type: 'chat',
    ...extra
  });

  beforeEach(() => {
    cy.login();
    const serverUrl = Cypress.env('serverUrl');
    // The AI flow is played through the websocket: the real server would answer that the AI is
    // not configured on this instance
    cy.intercept({ method: 'POST', url: `${serverUrl}/api/v1/message` }, { body: {} });
    cy.visit('/dashboard/chat');
    cy.waitForWebSocket();
  });

  it('Should stay from the start of the AI work to its end, tool calls included', () => {
    const i18n = Cypress.env('i18n');
    cy.get('textarea').type('Are the living room lights on?{enter}');
    cy.get('[data-cy=chat-ai-thinking]').should('not.exist');

    cy.sendWebSocket({ type: 'message.ai-thinking', payload: { thinking: true } });
    cy.get('[data-cy=chat-ai-thinking]')
      .should('be.visible')
      .i18n('chat.aiThinking.label');
    // the first phrase is always the plain one
    cy.get('[data-cy=chat-ai-thinking-phrase]').i18n('chat.aiThinking.phrases.thinking');

    // a tool call does not end the work
    cy.sendWebSocket({
      type: 'message.new',
      payload: gladysMessage({ message_type: 'tool_call', tool_name: 'device_get_state', tool_status: 'success' })
    });
    cy.contains('device_get_state').should('be.visible');
    cy.get('[data-cy=chat-ai-thinking]').should('be.visible');

    // the phrase changes and the waiting time shows up once the wait is noticeable
    cy.get('[data-cy=chat-ai-thinking-phrase]', { timeout: 10000 }).should(
      'not.contain',
      i18n.chat.aiThinking.phrases.thinking
    );
    cy.get('[data-cy=chat-ai-thinking-elapsed]', { timeout: 10000 }).should('be.visible');

    cy.sendWebSocket({ type: 'message.new', payload: gladysMessage({ text: 'Yes, both lights are on.' }) });
    cy.sendWebSocket({ type: 'message.ai-thinking', payload: { thinking: false } });
    cy.contains('Yes, both lights are on.').should('be.visible');
    cy.get('[data-cy=chat-ai-thinking]').should('not.exist');
  });

  it('Should not be left spinning when the end of the work was missed', () => {
    cy.get('textarea').type('Hello{enter}');
    cy.sendWebSocket({ type: 'message.ai-thinking', payload: { thinking: true } });
    cy.get('[data-cy=chat-ai-thinking]').should('be.visible');

    // the chat is left: the end of the work is not listened to any more
    cy.get('a[href="/dashboard/history"]')
      .first()
      .click();
    cy.sendWebSocket({ type: 'message.ai-thinking', payload: { thinking: false } });
    cy.get('a[href="/dashboard/chat"]')
      .first()
      .click();
    cy.get('textarea').should('be.visible');
    cy.get('[data-cy=chat-ai-thinking]').should('not.exist');
  });
});
