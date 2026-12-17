import PropTypes from 'prop-types';
import React from 'react';

import OriginalBlocksContainer from 'openblock-gui/src/containers/blocks.jsx';
import {attachVmToBlocksBridge} from '../../addonBlocksBridge';
import {createEffectiveRealtimeStore} from '../../uploadSpriteRuntime';

class UploadSpriteBlocks extends React.Component {
    constructor (props, context) {
        super(props, context);
        this.proxyStore = context && context.store ? createEffectiveRealtimeStore(context.store) : null;
    }

    componentDidMount () {
        if (this.props && this.props.vm) {
            attachVmToBlocksBridge(this.props.vm);
        }
    }

    render () {
        const storeProp = this.proxyStore ? {store: this.proxyStore} : {};
        return (
            <OriginalBlocksContainer
                {...this.props}
                {...storeProp}
            />
        );
    }
}

UploadSpriteBlocks.propTypes = {
    vm: PropTypes.shape({
        runtime: PropTypes.shape({})
    })
};

UploadSpriteBlocks.contextTypes = {
    store: PropTypes.shape({
        dispatch: PropTypes.func,
        getState: PropTypes.func,
        subscribe: PropTypes.func
    })
};

export default UploadSpriteBlocks;
