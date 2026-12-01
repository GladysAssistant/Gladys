import { Text } from 'preact-i18n';
import cx from 'classnames';
import { isBright } from '../../utils/color';
import { getCalendarColor, getCalendarSource, getCalendarOwnerName } from './utils';
import style from './style.css';

/**
 * The calendars of the page, grouped by owner when several members share
 * theirs: color, source (CalDAV, the integration that publishes it), and
 * whether the user's own calendar is shared with the household. A click hides
 * or shows a calendar, "Only" keeps that one alone. Below the large screens
 * it turns into a scrolling row of chips.
 */
const CalendarLegend = ({
  dictionary,
  calendars,
  user,
  users,
  integrations,
  hiddenCalendars,
  eventCounts,
  onToggle,
  onShowOnly,
  onShowAll
}) => {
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
            const source = getCalendarSource(calendar, integrations);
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
                  onClick={() => onToggle(calendar.id)}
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
                    <span class={style.legendName}>{calendar.name}</span>
                    <span class={style.legendSource}>
                      {source}
                      {source && group.mine && ' · '}
                      {group.mine &&
                        (calendar.shared ? (
                          <Text id="calendar.legend.shared" />
                        ) : (
                          <Text id="calendar.legend.private" />
                        ))}
                    </span>
                  </span>
                  <span class={style.legendCount}>{eventCounts[calendar.id] || 0}</span>
                </button>
                <button
                  type="button"
                  class={style.legendOnly}
                  title={onlyOne ? dictionary.showAll : dictionary.onlyTitle}
                  onClick={() => (onlyOne ? onShowAll() : onShowOnly(calendar.id))}
                  data-cy="calendar-legend-only"
                >
                  <Text id="calendar.legend.only" />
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
        <span class={style.legendHint}>
          {hiddenCount > 0 ? (
            <Text id="calendar.legend.hiddenCount" plural={hiddenCount} fields={{ count: hiddenCount }} />
          ) : (
            <Text id="calendar.legend.hint" />
          )}
        </span>
      </div>
    </nav>
  );
};

export default CalendarLegend;
