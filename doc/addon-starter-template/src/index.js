const BrokenOverlay = () => {
    throw new Error('Test crash');
};

export const register = host => {
    host.registerSlot('WorkspaceOverlay', BrokenOverlay);
};

export default register;