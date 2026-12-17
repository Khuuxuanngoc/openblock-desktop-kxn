/**
 * Giai đoạn 1 — Ví dụ mẫu cho `Make_myBlock/myBlockAddon-src/src/index.js`
 * Minh họa:
 *  1) Tạo Block Pack `mkeExtra` chứa khối `wait2` (không khóa vòng lặp, gọi `repeat();` liên tục)
 *  2) Chèn `wait2` vào ngay cuối nhóm `Control` có sẵn qua `registerToolboxModifier`
 *  3) Sửa trực tiếp khối built-in `control_wait` (đổi màu hoặc ghi đè C++ generator)
 */
export const register = host => {
    // 1. Khai báo bộ khối mới cho cả Board (Arduino) lẫn Sprite
    host.registerBlockPack({
        id: 'mkeExtra',
        target: 'both',
        name: {
            en: 'MKE Extra',
            vi: 'MKE Mở rộng'
        },
        colour: '#FF8C1A',
        secondaryColour: '#D9720B',
        blocks: [
            {
                opcode: 'wait2',
                type: 'command',
                text: {
                    en: 'wait2 %1 seconds (with repeat)',
                    vi: 'đợi2 %1 giây (chạy nền repeat)'
                },
                args: [
                    {
                        type: 'input_value',
                        name: 'DURATION'
                    }
                ],
                toolboxXml:
                    '<block type="mkeExtra_wait2">' +
                    '<value name="DURATION">' +
                    '<shadow type="math_number"><field name="NUM">1</field></shadow>' +
                    '</value>' +
                    '</block>',
                arduino: (block, Blockly) => {
                    const sec = Blockly.Arduino.valueToCode(
                        block,
                        'DURATION',
                        Blockly.Arduino.ORDER_ATOMIC
                    ) || '1';
                    // Sinh hàm phụ trợ không khóa luồng: trong lúc chờ vẫn gọi repeat()
                    Blockly.Arduino.definitions_.mke_wait2 = [
                        'void mkeWait2(float sec) {',
                        '    unsigned long start = millis();',
                        '    unsigned long ms = (unsigned long)(sec * 1000.0);',
                        '    while (millis() - start < ms) {',
                        '        repeat();',
                        '    }',
                        '}'
                    ].join('\n');
                    return `mkeWait2(${sec});\n`;
                },
                sprite: args => new Promise(resolve => {
                    const sec = Math.max(0, Number(args.DURATION) || 0);
                    setTimeout(resolve, sec * 1000);
                })
            }
        ]
    });

    // 2. (Tùy chọn) Gắn nhanh nút kéo `mkeExtra_wait2` vào cuối category `Control`
    host.registerToolboxModifier(xml => {
        const controlEnd = '</category>';
        const idx = xml.indexOf('id="control"');
        if (idx === -1) {
            return xml;
        }
        const closeIdx = xml.indexOf(controlEnd, idx);
        if (closeIdx === -1) {
            return xml;
        }
        const snippet =
            '<block type="mkeExtra_wait2">' +
            '<value name="DURATION">' +
            '<shadow type="math_number"><field name="NUM">1</field></shadow>' +
            '</value>' +
            '</block>\n';
        return xml.slice(0, closeIdx) + snippet + xml.slice(closeIdx);
    });

    // 3. (Tùy chọn) Vá trực tiếp khối built-in `control_wait` của OpenBlock
    // host.patchBlock('control_wait', {
    //     colour: '#E65100',
    //     arduino: (block, Blockly, origGenerator) => {
    //         const originalCode = origGenerator ? origGenerator(block) : '';
    //         return `// Patched by myBlockAddon\n${originalCode}`;
    //     }
    // });
};

export default register;
