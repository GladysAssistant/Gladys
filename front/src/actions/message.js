import { RequestStatus } from '../utils/consts';
import update from 'immutability-helper';
import uuid from 'uuid';

const sortMessages = messages => messages.sort((a, b) => a.created_at - b.created_at);

function createActions(store) {
  const actions = {
    scrollToBottom() {
      setTimeout(() => {
        const chatWindow = document.getElementById('chat-window');
        if (chatWindow) {
          chatWindow.scrollTo(0, chatWindow.scrollHeight);
        }
      }, 20);
    },
    async getMessages(state) {
      store.setState({
        // the chat only listens while it is displayed: a thinking state left in the
        // store may have missed its end, it must not spin forever
        gladysIsThinking: false,
        MessageGetStatus: RequestStatus.Getting
      });
      try {
        let messages = await state.httpClient.get('/api/v1/message');
        // Force date usage
        messages.forEach(message => (message.created_at = new Date(message.created_at)));
        messages = sortMessages(messages);
        store.setState({
          messages,
          MessageGetStatus: RequestStatus.Success
        });
        actions.scrollToBottom();
      } catch (e) {
        store.setState({
          MessageGetStatus: RequestStatus.Error
        });
      }
    },
    updateMessageTextInput(state, e) {
      store.setState({
        currentMessageTextInput: e.target.value
      });
    },
    setMessageTextInput(state, text) {
      store.setState({
        currentMessageTextInput: text
      });
    },
    syncMessage(state, message) {
      let newMessages = store.getState().messages;
      // Check if message is already in the list
      if (message.id && newMessages.find(m => m.id === message.id)) {
        return;
      }
      newMessages = update(store.getState().messages, {
        $push: [message]
      });
      newMessages = sortMessages(newMessages);
      store.setState({
        messages: newMessages
      });
      actions.scrollToBottom();
    },
    // Driven by the server (message.ai-thinking), from the start of the AI work
    // to its very end: the tool calls and the answer arrive in between and
    // don't end it, so the indicator stays until Gladys is really done.
    setGladysThinkingStatus(state, payload) {
      const gladysIsThinking = Boolean(payload && payload.thinking);
      store.setState({
        gladysIsThinking
      });
      if (gladysIsThinking) {
        actions.scrollToBottom();
      }
    },
    // Displayed as soon as it arrives: while the AI works, the thinking
    // indicator already tells the user an answer is coming.
    pushMessage(state, message) {
      const newMessages = sortMessages(
        update(store.getState().messages, {
          $push: [message]
        })
      );
      store.setState({
        messages: newMessages
      });
      actions.scrollToBottom();
    },
    onKeyPress(state, e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        actions.sendMessage(state);
      }
    },
    async sendMessage(state, aiChatModel = 'auto') {
      if (!state.currentMessageTextInput || state.currentMessageTextInput.trim().length === 0) {
        return;
      }
      store.setState({
        MessageSendStatus: RequestStatus.Getting
      });
      const messageText = state.currentMessageTextInput;
      try {
        const id = uuid.v4();
        const newMessage = {
          text: messageText,
          created_at: new Date(),
          id
        };
        const messagePayload = {
          text: messageText,
          id
        };
        if (aiChatModel && aiChatModel !== 'auto') {
          messagePayload.model = aiChatModel;
        }
        // we first push the message
        const newState = update(state, {
          messages: {
            $push: [newMessage]
          },
          MessageSendStatus: {
            $set: RequestStatus.Getting
          },
          currentMessageTextInput: {
            $set: ''
          }
        });
        newState.messages = sortMessages(newState.messages);
        store.setState(newState);
        // then we send the message
        await state.httpClient.post('/api/v1/message', messagePayload);
        // then we remove the message loading
        const finalState = update(state, {
          messages: {
            $set: sortMessages(newState.messages)
          },
          MessageSendStatus: {
            $set: RequestStatus.Success
          },
          currentMessageTextInput: {
            $set: ''
          }
        });
        store.setState(finalState);
        actions.scrollToBottom();
      } catch (e) {
        store.setState({
          MessageSendStatus: RequestStatus.Error
        });
      }
    }
  };
  return actions;
}

export default createActions;
