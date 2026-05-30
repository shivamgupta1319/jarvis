const { exec } = require('child_process');

// ToolGuard logic to prevent destructive commands
const DANGEROUS_PATTERNS = [
    'rm -rf',
    'sudo',
    'mkfs',
    'dd ',
    '> /dev/sda'
];

function isCommandDangerous(command) {
    return DANGEROUS_PATTERNS.some(pattern => command.includes(pattern));
}

// Wrapping exec in a Promise
function executeShellCommand(command, bypassGuard = false) {
    return new Promise((resolve, reject) => {
        if (!bypassGuard && isCommandDangerous(command)) {
            return reject(new Error(`TOOL_GUARD_BLOCK: The command '${command}' is flagged as dangerous. User confirmation required.`));
        }

        exec(command, (error, stdout, stderr) => {
            if (error) {
                resolve(`Error: ${error.message}\nStderr: ${stderr}`);
            } else {
                resolve(stdout ? stdout.trim() : "Command executed successfully with no output.");
            }
        });
    });
}

function executeBackgroundTask(command, onComplete) {
    return new Promise((resolve) => {
        const { spawn } = require('child_process');
        const child = spawn(command, { shell: true });
        const taskId = Math.floor(Math.random() * 10000).toString();
        
        let output = "";
        child.stdout.on('data', data => output += data.toString());
        child.stderr.on('data', data => output += data.toString());
        
        child.on('close', (code) => {
            if (onComplete) {
                onComplete(taskId, command, output, code);
            }
        });
        
        resolve(`Background task started with ID: ${taskId}.`);
    });
}

module.exports = {
    executeShellCommand,
    executeBackgroundTask,
    isCommandDangerous
};
