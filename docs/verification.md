# System Verification Plan

## 1. UI & Desktop Integration
- Verify Tauri app launches correctly on Ubuntu.
- Verify window transparency and overlay behaviors.

## 2. Audio Pipeline
- Verify React successfully captures microphone input.
- Verify STT engine accurately transcribes audio with < 1s latency.
- Verify TTS engine plays back generated text smoothly.

## 3. Agent & Tool Execution
- Verify the LLM correctly parses intents and selects the right tools.
- Verify `execute_shell` accurately runs non-destructive bash commands.
- Verify Tool Guard successfully blocks `rm -rf /` and similar patterns.

## 4. End-to-End Flow
- Provide a complex prompt ("Create a text file with a python hello world script, then run it").
- Verify the entire sequence (Listen -> Plan -> Act -> Speak) completes successfully without errors.
