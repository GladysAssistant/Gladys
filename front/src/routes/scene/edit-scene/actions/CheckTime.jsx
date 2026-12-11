import Select from '../../../../components/form/Select';
import DayPills from '../../../../components/scene/DayPills';
import PhoneNativeField from '../../../../components/scene/PhoneNativeField';
import { isMobileViewport } from '../../../../utils/mobileViewport';
import { Component } from 'preact';
import DatePicker from 'react-datepicker';
import { connect } from 'unistore/preact';
import { format } from 'date-fns';
import { Text, Localizer } from 'preact-i18n';
import get from 'get-value';

import 'react-datepicker/dist/react-datepicker.css';
import datePickerStyle from '../../../../components/datePicker.css';
import style from './CheckTime.css';

import { fr, de, es, ja } from 'date-fns/locale';

const weekDays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const LOCALES = { fr, de, es, ja };

class CheckTime extends Component {
  handleBeforeTimeChange = time => {
    const timeFormatted = time ? format(time, 'HH:mm') : undefined;
    this.props.updateActionProperty(this.props.path, 'before', timeFormatted);
  };
  handleBeforeAfterChange = time => {
    const timeFormatted = time ? format(time, 'HH:mm') : undefined;
    this.props.updateActionProperty(this.props.path, 'after', timeFormatted);
  };
  // the native fields of a phone give the stored format directly; an emptied one clears the bound
  setAfter = time => {
    this.props.updateActionProperty(this.props.path, 'after', time);
  };
  setBefore = time => {
    this.props.updateActionProperty(this.props.path, 'before', time);
  };
  setDaysOfTheWeek = days => {
    this.props.updateActionProperty(this.props.path, 'days_of_the_week', days.length > 0 ? days : undefined);
  };
  handleDayOfTheWeekChange = options => {
    const values = options ? options.map(option => option.value) : undefined;
    this.props.updateActionProperty(this.props.path, 'days_of_the_week', values);
  };

  render() {
    const language = get(this.props, 'user.language');
    const { path } = this.props;
    const localeSet = LOCALES[language] || 'en';
    const before = this.props.action.before
      ? new Date().setHours(this.props.action.before.substr(0, 2), this.props.action.before.substr(3, 2))
      : null;
    const after = this.props.action.after
      ? new Date().setHours(this.props.action.after.substr(0, 2), this.props.action.after.substr(3, 2))
      : null;
    const daysOfTheWeekOptions = weekDays.map(weekDay => ({
      value: weekDay,
      label: <Text id={`editScene.triggersCard.scheduledTrigger.daysOfTheWeek.${weekDay}`} />
    }));
    const selectedWeekDaysOptions = this.props.action.days_of_the_week
      ? this.props.action.days_of_the_week.map(day => daysOfTheWeekOptions.find(option => option.value === day))
      : [];
    return (
      <div>
        {path && !path.includes('.if') && (
          <p>
            <small>
              <Text id="editScene.actionsCard.checkTime.description" />
            </small>
          </p>
        )}
        <div class="row">
          <div class="col">
            <div class="form-group">
              <div class="form-label">
                <Text id="editScene.actionsCard.checkTime.afterLabel" />
              </div>
              <PhoneNativeField type="time" value={this.props.action.after} onChange={this.setAfter} clearable>
                <Localizer>
                  <DatePicker
                    selected={after}
                    className="form-control"
                    popperClassName={datePickerStyle.datePickerPopper}
                    portalId="scene-editor-datepicker"
                    clearButtonClassName={style.clearButtonCustom}
                    locale={localeSet}
                    onChange={this.handleBeforeAfterChange}
                    placeholderText={<Text id="editScene.actionsCard.checkTime.afterLabel" />}
                    showTimeSelect
                    showTimeSelectOnly
                    isClearable
                    timeIntervals={5}
                    timeCaption={<Text id="editScene.actionsCard.checkTime.afterLabel" />}
                    dateFormat="HH:mm"
                  />
                </Localizer>
              </PhoneNativeField>
            </div>
          </div>
          <div class="col">
            <div class="form-group">
              <div class="form-label">
                <Text id="editScene.actionsCard.checkTime.beforeLabel" />
              </div>
              <PhoneNativeField type="time" value={this.props.action.before} onChange={this.setBefore} clearable>
                <Localizer>
                  <DatePicker
                    selected={before}
                    className="form-control"
                    popperClassName={datePickerStyle.datePickerPopper}
                    portalId="scene-editor-datepicker"
                    clearButtonClassName={style.clearButtonCustom}
                    locale={localeSet}
                    onChange={this.handleBeforeTimeChange}
                    placeholderText={<Text id="editScene.actionsCard.checkTime.beforeLabel" />}
                    showTimeSelect
                    showTimeSelectOnly
                    isClearable
                    timeIntervals={5}
                    timeCaption={<Text id="editScene.actionsCard.checkTime.beforeLabel" />}
                    dateFormat="HH:mm"
                  />
                </Localizer>
              </PhoneNativeField>
            </div>
          </div>
        </div>
        <div class="form-group">
          <div class="form-label">
            <Text id="editScene.actionsCard.checkTime.daysOfTheWeekLabel" />
          </div>
          {isMobileViewport() ? (
            <DayPills value={this.props.action.days_of_the_week} onChange={this.setDaysOfTheWeek} language={language} />
          ) : (
            <Select
              defaultValue={[]}
              isMulti
              value={selectedWeekDaysOptions}
              onChange={this.handleDayOfTheWeekChange}
              options={daysOfTheWeekOptions}
              className="react-select-container"
              classNamePrefix="react-select"
            />
          )}
        </div>
      </div>
    );
  }
}

export default connect('user', {})(CheckTime);
