describe('Chat AI thinking indicator', () => {
  const gladysMessage = extra => ({
    id: `${Math.random()}`,
    sender_id: null,
    created_at: new Date().toISOString(),
    message_type: 'chat',
    ...extra
  });
  const thinking = value => ({ type: 'message.ai-thinking', payload: { thinking: value } });

  beforeEach(() => {
    cy.login();
    const serverUrl = Cypress.env('serverUrl');
    // The AI flow is played through the websocket: the real server would answer that the AI is
    // not configured on this instance
    cy.intercept({ method: 'POST', url: `${serverUrl}/api/v1/message` }, { body: {} });
    cy.intercept({ method: 'GET', url: `${serverUrl}/api/v1/message` }).as('getMessages');
  });

  const openChat = options => {
    cy.visit('/dashboard/chat', options);
    cy.waitForWebSocket();
    cy.wait('@getMessages');
  };

  it('Should stay from the start of the AI work to its end, tool calls included', () => {
    openChat();
    const i18n = Cypress.env('i18n');
    cy.get('textarea').type('Are the living room lights on?{enter}');
    cy.get('[data-cy=chat-ai-thinking]').should('not.exist');

    cy.sendWebSocket(thinking(true));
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
    cy.sendWebSocket(thinking(false));
    cy.contains('Yes, both lights are on.').should('be.visible');
    cy.get('[data-cy=chat-ai-thinking]').should('not.exist');
  });

  it('Should not be ended by the answer to the request of the message', () => {
    const serverUrl = Cypress.env('serverUrl');
    // Gladys starts the AI work, and may already answer, before it answers the request
    cy.intercept({ method: 'POST', url: `${serverUrl}/api/v1/message` }, req =>
      req.reply({ body: {}, delay: 1500 })
    ).as('sendMessage');
    openChat();
    cy.get('textarea').type('Are the living room lights on?{enter}');
    cy.sendWebSocket(thinking(true));
    cy.sendWebSocket({
      type: 'message.new',
      payload: gladysMessage({ message_type: 'tool_call', tool_name: 'device_get_state', tool_status: 'success' })
    });
    cy.get('[data-cy=chat-ai-thinking]').should('be.visible');

    cy.wait('@sendMessage');
    // nothing shows that the app handled the answer to the request when it does it right: what
    // is checked is that nothing disappears afterwards
    // eslint-disable-next-line cypress/no-unnecessary-waiting
    cy.wait(500);
    cy.get('[data-cy=chat-ai-thinking]').should('be.visible');
    cy.contains('device_get_state').should('be.visible');
  });

  it('Should follow the AI work while another page is displayed', () => {
    openChat();
    cy.sendWebSocket(thinking(true));
    cy.get('[data-cy=chat-ai-thinking]').should('be.visible');

    // still working when the user comes back
    cy.get('a[href="/dashboard/history"]')
      .first()
      .click();
    cy.get('[data-cy=chat-ai-thinking]').should('not.exist');
    cy.get('a[href="/dashboard/chat"]')
      .first()
      .click();
    cy.wait('@getMessages');
    cy.get('[data-cy=chat-ai-thinking]').should('be.visible');

    // done while the user was away
    cy.get('a[href="/dashboard/history"]')
      .first()
      .click();
    cy.sendWebSocket(thinking(false));
    cy.get('a[href="/dashboard/chat"]')
      .first()
      .click();
    cy.wait('@getMessages');
    cy.get('textarea').should('be.visible');
    cy.get('[data-cy=chat-ai-thinking]').should('not.exist');
  });

  it('Should not spin forever when the connection drops', () => {
    openChat();
    cy.sendWebSocket(thinking(true));
    cy.get('[data-cy=chat-ai-thinking]').should('be.visible');

    // the end of the work may be sent while the socket is down: it would be lost
    cy.dropWebSocket();
    cy.get('[data-cy=chat-ai-thinking]').should('not.exist');
  });

  it('Should keep the same phrase when the user asks for less motion', () => {
    openChat({
      onBeforeLoad(win) {
        const matchMedia = win.matchMedia.bind(win);
        cy.stub(win, 'matchMedia').callsFake(query =>
          query === '(prefers-reduced-motion: reduce)' ? { ...matchMedia(query), matches: true } : matchMedia(query)
        );
      }
    });
    cy.sendWebSocket(thinking(true));
    // once the waiting time shows up, the phrase would have changed already
    cy.get('[data-cy=chat-ai-thinking-elapsed]', { timeout: 10000 }).should('be.visible');
    cy.get('[data-cy=chat-ai-thinking-phrase]').i18n('chat.aiThinking.phrases.thinking');
  });
});
