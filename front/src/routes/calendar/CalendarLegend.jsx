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

/**
 * The calendars of the page, grouped by owner when several members share
 * theirs: color, name, number of events, the external integration that
 * publishes it (never "CalDAV" or "Webcal") and an icon when the user's own
 * calendar is shared with the household. A click hides or shows a calendar; a
 * double-click (a long press on a touch screen) keeps it alone, or shows all
 * of them again when it already is. The keyboard gets a button for that,
 * shown when it takes the focus. Below the large screens the legend turns into
 * a scrolling row of chips.
 */
class CalendarLegend extends Component {
  cancelPress = () => {
    if (this.press) {
      clearTimeout(this.press.timer);
      this.press = null;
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
    // the keyboard (0) and the first click toggle; the second click of a
    // double-click undoes the first one and keeps the calendar alone
    if (e.detail === 2) {
      this.props.onIsolate(calendarId, true);
    } else if (e.detail < 2) {
      this.props.onToggle(calendarId);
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
  }

  render({ dictionary, calendars, user, users, integrations, hiddenCalendars, eventCounts, onIsolate, onShowAll }) {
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
      <nav class={style.legend} aria-label={dictionary.label} data-cy="calendar-legend">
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
        <div class={style.legendFooter}>
          {hiddenCount > 0 && (
            <button type="button" class={style.legendShowAll} onClick={onShowAll} data-cy="calendar-legend-show-all">
              <Text id="calendar.legend.showAll" />
            </button>
          )}
          {hiddenCount > 0 && (
            <span class={style.legendHint}>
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
      </nav>
    );
  }
}

export default CalendarLegend;
