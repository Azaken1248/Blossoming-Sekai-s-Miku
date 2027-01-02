import { customer, dev } from './line.ts';

export const GENERAL_LINES = {
    'error.command': dev('A command failed', '❌ Something went wrong running that command.'),
    'error.button': dev('A button or menu failed', '❌ Error processing request.'),
    'error.settings': dev('The settings lack something', '⚠️ Configuration error: {problem}. Please contact an admin.'),

    'log.line': dev('Around every line in the log channel', '`[{time}]` 🎵 **{username}**: {text}'),

    'field.task': dev('Field on cards', 'Task'),
    'field.role': dev('Field on cards', 'Role'),
    'field.type': dev('Field on cards', 'Type'),
    'field.reason': dev('Field on cards', 'Reason'),
    'field.description': dev('Field on cards', 'Description'),
    'field.user': dev('Field on cards', 'User'),
    'field.username': dev('Field on cards', 'Username'),
    'field.status': dev('Field on cards', 'Status'),

    'list.continued': dev('Name of a field that continues', '{name} (Cont.)'),
    'list.more': dev('End of a list that is cut', '…and {count} more. See them all with `/tasks`'),
    'list.first': dev('Button under a list', 'First'),
    'list.previous': dev('Button under a list', 'Previous'),
    'list.next': dev('Button under a list', 'Next'),
    'list.last': dev('Button under a list', 'Last'),

    'task.paused': dev('In place of the deadline of a paused task', 'Paused (On Hiatus), full time restarts on return'),
    'task.waiting': dev('Under a task in /tasks that waits for an answer', '⏳ Waiting for review since {since}'),
    'task.extended': dev('After an extended task', '[Extended]'),
    'task.late': dev('After a late task in a menu', '[LATE]'),
    'task.description': dev('Description of a task in a list', '**Description:** {description}'),

    'ping.checking': customer('Reply to /ping at first', 'Checking connection... ♪'),
    'ping.title': customer('Title of /ping', '🎤 Connection Check!'),
    'ping.text': customer('Text of /ping', "Looks like I'm responding just fine! Everything's working smoothly~"),
    'ping.time': dev('Field on /ping', 'Response Time'),
    'ping.timeValue': dev('Response time on /ping', '{ms}ms'),
    'ping.fast': dev('Status on /ping', '✨ Excellent!'),
    'ping.good': dev('Status on /ping', '👍 Good!'),
    'ping.slow': dev('Status on /ping', '⚠️ A bit slow...'),
    'ping.footer': customer('Footer of /ping', 'Ready to help anytime!'),

    'uptime.title': customer('Title of /uptime', '🎵 How Long Have I Been Here?'),
    'uptime.text': customer('Text of /uptime', "I've been working hard for this SEKAI! Let's keep the momentum going~"),
    'uptime.time': dev('Field on /uptime', 'Time Online'),
    'uptime.timeValue': dev('Time online on /uptime', '**{days}** days, **{hours}** hours, **{minutes}** minutes'),
    'uptime.status': customer('Status on /uptime', '💚 Running strong!'),
    'uptime.footer': customer('Footer of /uptime', "Always here to support everyone's creative journey!"),
};
