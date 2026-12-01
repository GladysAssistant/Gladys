import { Component } from 'preact';
import { Text } from 'preact-i18n';
import cx from 'classnames';
import { isBright } from '../../utils/color';
import { getCalendarColor, getCalendarIntegrationName, getCalendarOwnerName } from './utils';
import style from './style.css';

// a press held this long on a touch screen keeps the calendar alone
const LONG_PRESS_MS = 500;
// a finger moving more than this scrolls the row of chips: no long press
const LONG_PRESS_SLOP = 10;
// a click waits this long for a second one: a double-click is one action,
// not a calendar hidden then all the others
const DOUBLE_CLICK_MS = 250;
// the legend reduced to the colors, remembered in this browser
const COLLAPSED_KEY = 'calendar_legend_collapsed';

const readCollapsed = () => {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === 'true';
  } catch (e) {
    return false;
  }
};

/**
 * The calendars of the page, grouped by owner when several members share
 * theirs: color, name, number of events, the external integration that
 * publishes it (never "CalDAV" or "Webcal") and an icon when the user's own
 * calendar is shared with the household. A click hides or shows a calendar; a
 * double-click (a long press on a touch screen) keeps it alone, or shows all
 * of them again when it already is. The keyboard gets a button for that,
 * shown when it takes the focus. The legend folds down to its colors. Below
 * the large screens it turns into a scrolling row of chips.
 */
class CalendarLegend extends Component {
  state = { collapsed: readCollapsed() };

  toggleCollapsed = () => {
    const collapsed = !this.state.collapsed;
    // the views get the width back: react-big-calendar measures its rows on
    // a resize of the window
    this.setState({ collapsed }, () => window.dispatchEvent(new Event('resize')));
    try {
      localStorage.setItem(COLLAPSED_KEY, String(collapsed));
    } catch (e) {
      // private browsing: the choice lasts until the page is left
    }
  };

  cancelPress = () => {
    if (this.press) {
      clearTimeout(this.press.timer);
      this.press = null;
    }
  };

  // the toggle of a first click, now: another calendar was clicked meanwhile
  flushToggle = () => {
    if (this.pendingToggle) {
      clearTimeout(this.pendingToggle.timer);
      const { calendarId } = this.pendingToggle;
      this.pendingToggle = null;
      this.props.onToggle(calendarId);
    }
  };

  onPointerDown = (calendarId, e) => {
    this.cancelPress();
    this.longPressed = false;
    // the mouse has the double-click
    if (e.pointerType === 'mouse') {
      return;
    }
    this.press = {
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        this.press = null;
        this.longPressed = true;
        this.props.onIsolate(calendarId, false);
      }, LONG_PRESS_MS)
    };
  };

  onPointerMove = e => {
    if (this.press && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > LONG_PRESS_SLOP) {
      this.cancelPress();
    }
  };

  onClick = (calendarId, e) => {
    // the click that ends a long press
    if (this.longPressed) {
      this.longPressed = false;
      return;
    }
    // the keyboard: at once
    if (!e.detail) {
      this.flushToggle();
      this.props.onToggle(calendarId);
      return;
    }
    if (e.detail === 1) {
      this.flushToggle();
      this.pendingToggle = {
        calendarId,
        timer: setTimeout(() => {
          this.pendingToggle = null;
          this.props.onToggle(calendarId);
        }, DOUBLE_CLICK_MS)
      };
      return;
    }
    if (e.detail === 2) {
      // a slow double-click: its first click already toggled the calendar
      const toggled = !(this.pendingToggle && this.pendingToggle.calendarId === calendarId);
      if (!toggled) {
        clearTimeout(this.pendingToggle.timer);
        this.pendingToggle = null;
      }
      this.flushToggle();
      this.props.onIsolate(calendarId, toggled);
    }
  };

  // no menu, no text selection under a long press
  onContextMenu = e => {
    if (this.press || this.longPressed) {
      e.preventDefault();
    }
  };

  componentWillUnmount() {
    this.cancelPress();
    if (this.pendingToggle) {
      clearTimeout(this.pendingToggle.timer);
    }
  }

  render(
    {
      dictionary,
      calendars,
      user,
      users,
      integrations,
      hiddenCalendars,
      eventCounts,
      onIsolate,
      onShowAll,
      dayColumns,
      onDayColumnsChange
    },
    { collapsed }
  ) {
    const groups = [];
    calendars.forEach(calendar => {
      const ownerName = getCalendarOwnerName(calendar, user, users);
      const mine = ownerName === null;
      const key = mine ? 'me' : calendar.user_id;
      let group = groups.find(oneGroup => oneGroup.key === key);
      if (!group) {
        group = { key, mine, ownerName, calendars: [] };
        groups.push(group);
      }
      group.calendars.push(calendar);
    });
    // the user's own calendars first, then the members by first name
    groups.sort((a, b) => b.mine - a.mine || (a.ownerName || '').localeCompare(b.ownerName || ''));
    const hiddenCount = calendars.filter(calendar => hiddenCalendars.includes(calendar.id)).length;
    const visibleCount = calendars.length - hiddenCount;

    return (
      <nav
        class={cx(style.legend, { [style.legendCollapsed]: collapsed })}
        aria-label={dictionary.label}
        data-cy="calendar-legend"
      >
        <div class={style.legendHead}>
          <span class={style.legendTitle}>{dictionary.label}</span>
          <button
            type="button"
            class={style.legendCollapse}
            aria-expanded={collapsed ? 'false' : 'true'}
            aria-label={collapsed ? dictionary.expand : dictionary.collapse}
            title={collapsed ? dictionary.expand : dictionary.collapse}
            onClick={this.toggleCollapsed}
            data-cy="calendar-legend-collapse"
          >
            <i class={cx('fe', collapsed ? 'fe-chevrons-right' : 'fe-chevrons-left')} aria-hidden="true" />
          </button>
        </div>
        <div class={style.legendList}>
          {groups.map(group => (
            <div class={style.legendGroup} key={group.key}>
              {/* one owner only: naming them says nothing */}
              {groups.length > 1 && (
                <div class={style.legendOwner}>
                  <span class={style.legendAvatar} aria-hidden="true">
                    {group.mine ? <i class="fe fe-user" /> : (group.ownerName || '?').charAt(0)}
                  </span>
                  {group.mine && <Text id="calendar.legend.me" />}
                  {!group.mine && (group.ownerName || <Text id="calendar.legend.unknownOwner" />)}
                </div>
              )}
              {group.calendars.map(calendar => {
                const hidden = hiddenCalendars.includes(calendar.id);
                const color = getCalendarColor(calendar);
                const integrationName = getCalendarIntegrationName(calendar, integrations);
                const onlyOne = !hidden && visibleCount === 1;
                return (
                  <div
                    class={cx(style.legendCalendar, { [style.legendCalendarHidden]: hidden })}
                    key={calendar.id}
                    data-cy="calendar-legend-calendar"
                  >
                    <button
                      type="button"
                      class={style.legendToggle}
                      aria-pressed={hidden ? 'false' : 'true'}
                      // folded down to its color: the name on hover, and for
                      // screen readers
                      title={collapsed ? calendar.name : undefined}
                      onClick={e => this.onClick(calendar.id, e)}
                      onPointerDown={e => this.onPointerDown(calendar.id, e)}
                      onPointerMove={this.onPointerMove}
                      onPointerUp={this.cancelPress}
                      onPointerCancel={this.cancelPress}
                      onPointerLeave={this.cancelPress}
                      onContextMenu={this.onContextMenu}
                      data-cy="calendar-legend-toggle"
                    >
                      <span
                        class={style.legendSwatch}
                        style={{ '--calendar-color': color, color: isBright(color) ? '#1c2334' : '#fff' }}
                        aria-hidden="true"
                      >
                        <i class="fe fe-check" />
                      </span>
                      <span class={style.legendText}>
                        <span class={style.legendName}>
                          {calendar.name}
                          {group.mine && calendar.shared && (
                            <i
                              class={cx('fe', 'fe-users', style.legendShared)}
                              role="img"
                              title={dictionary.shared}
                              aria-label={dictionary.shared}
                              data-cy="calendar-legend-shared"
                            />
                          )}
                        </span>
                        {integrationName && <span class={style.legendSource}>{integrationName}</span>}
                      </span>
                      <span class={style.legendCount}>{eventCounts[calendar.id] || 0}</span>
                    </button>
                    <button
                      type="button"
                      class={style.legendOnly}
                      title={onlyOne ? dictionary.showAll : dictionary.onlyTitle}
                      onClick={() => onIsolate(calendar.id, false)}
                      data-cy="calendar-legend-only"
                    >
                      <Text id={onlyOne ? 'calendar.legend.showAll' : 'calendar.legend.only'} />
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div class={style.legendFooter} data-cy="calendar-legend-footer">
          {hiddenCount > 0 && (
            <button type="button" class={style.legendShowAll} onClick={onShowAll} data-cy="calendar-legend-show-all">
              <Text id="calendar.legend.showAll" />
            </button>
          )}
          {hiddenCount > 0 && (
            <span class={style.legendHint} data-cy="calendar-legend-hidden-count">
              <Text id="calendar.legend.hiddenCount" plural={hiddenCount} fields={{ count: hiddenCount }} />
            </span>
          )}
          {hiddenCount === 0 && (
            <span class={cx(style.legendHint, style.legendHintPointer)}>
              <Text id="calendar.legend.hint" />
            </span>
          )}
          {hiddenCount === 0 && (
            <span class={cx(style.legendHint, style.legendHintTouch)}>
              <Text id="calendar.legend.hintTouch" />
            </span>
          )}
        </div>
        {/* the day view only: one column per calendar */}
        {dayColumns !== null && (
          <label class={cx('custom-switch', style.legendSwitch)} data-cy="calendar-legend-day-columns">
            <input
              type="checkbox"
              class="custom-switch-input"
              checked={dayColumns}
              onChange={e => onDayColumnsChange(e.target.checked)}
            />
            <span class="custom-switch-indicator" />
            <span class="custom-switch-description">
              <Text id="calendar.legend.dayColumns" />
            </span>
          </label>
        )}
      </nav>
    );
  }
}

export default CalendarLegend;
