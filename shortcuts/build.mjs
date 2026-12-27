// Build a blank, unsigned iOS Shortcut on macOS. No account, secrets, or network required.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const actions = []
const questions = []
const uuid = () => randomUUID().toUpperCase()
const input = { Type: 'ExtensionInput' }
const attachment = (Value) => ({ WFSerializationType: 'WFTextTokenAttachment', Value })

// Shortcuts stores interpolations at UTF-16 offsets in a text field.
function field(prefix, variable) {
  const Value = { string: prefix }
  if (variable) {
    Value.string += '\uFFFC'
    Value.attachmentsByRange = { [`{${prefix.length}, 1}`]: variable }
  }
  return { WFSerializationType: 'WFTextTokenString', Value }
}

function dictionary(entries) {
  const items = Object.entries(entries).map(([key, value]) => ({
    WFItemType: 0,
    WFKey: field(key),
    WFValue: value,
  }))
  return { WFSerializationType: 'WFDictionaryFieldValue', Value: { WFDictionaryFieldValueItems: items } }
}

function action(name, params, OutputName) {
  const OutputUUID = uuid()
  actions.push({
    WFWorkflowActionIdentifier: 'is.workflow.actions.' + name,
    WFWorkflowActionParameters: OutputName ? { ...params, UUID: OutputUUID } : params,
  })
  return { Type: 'ActionOutput', OutputUUID, OutputName }
}

function setting(Text) {
  questions.push({
    ActionIndex: actions.length,
    Category: 'Parameter',
    ParameterKey: 'WFTextActionText',
    Text,
  })
  return action('gettext', { WFTextActionText: '' }, 'Text')
}

function branch(variable, yes, no, condition = { WFCondition: 100 /* has a value */ }) {
  const GroupingIdentifier = uuid()
  action('conditional', {
    GroupingIdentifier,
    WFControlFlowMode: 0,
    WFInput: { Type: 'Variable', Variable: attachment(variable) },
    ...condition,
  })
  yes()
  if (no) {
    action('conditional', { GroupingIdentifier, WFControlFlowMode: 1 })
    no()
  }
  return action('conditional', { GroupingIdentifier, WFControlFlowMode: 2 }, 'If Result')
}

const endpoint = setting('输入完整记账地址，以 /api/capture 结尾')
const token = setting('粘贴 Kai 的快捷指令令牌，无需填 Bearer')
const notify = (WFNotificationActionBody) =>
  action('notification', {
    WFNotificationActionTitle: 'Kai 记账',
    WFNotificationActionBody,
  })
const post = (key, value) =>
  action(
    'downloadurl',
    {
      WFURL: field('', endpoint),
      WFHTTPMethod: 'POST',
      WFHTTPBodyType: 'JSON',
      WFHTTPHeaders: dictionary({ Authorization: field('Bearer ', token) }),
      WFJSONValues: dictionary({ source: field('shortcut'), [key]: field('', value) }),
    },
    'Contents of URL'
  )

const photo = branch(
  input,
  () => {
    const count = action('count', { Input: attachment(input), WFCountType: 'Items' }, 'Count')
    branch(
      count,
      () => {
        notify('一次请分享一张账单，尚未入账。')
        action('exit', {})
      },
      null,
      { WFCondition: 2 /* greater than */, WFNumberValue: 1 }
    )
    action('detect.images', { WFInput: attachment(input) }, 'Images')
  },
  () => {
    action('takephoto', { WFPhotoCount: 1, WFCameraCaptureShowPreview: true }, 'Photo')
  }
)

const response = branch(
  photo,
  () => {
    const jpeg = action(
      'image.convert',
      {
        WFInput: attachment(photo),
        WFImageFormat: 'JPEG',
        WFImageCompressionQuality: 0.85,
        WFImagePreserveMetadata: false,
      },
      'Converted Image'
    )
    const encoded = action(
      'base64encode',
      {
        WFInput: attachment(jpeg),
        WFEncodeMode: 'Encode',
        WFBase64LineBreakMode: 'None',
      },
      'Base64 Encoded'
    )
    post('image', encoded)
  },
  () => post('text', input)
)

const message = action(
  'getvalueforkey',
  {
    WFInput: attachment(response),
    WFDictionaryKey: 'message',
  },
  'Dictionary Value'
)
branch(
  message,
  () => notify(field('', message)),
  () => notify('未收到入账结果，请先检查账本。')
)

const shortcut = {
  WFWorkflowClientVersion: '4018.0.4',
  WFWorkflowMinimumClientVersion: 900,
  WFWorkflowMinimumClientVersionString: '900',
  WFWorkflowHasShortcutInputVariables: true,
  WFWorkflowHasOutputFallback: false,
  WFWorkflowInputContentItemClasses: ['WFImageContentItem', 'WFStringContentItem'],
  WFWorkflowOutputContentItemClasses: [],
  WFWorkflowTypes: ['ActionExtension'],
  WFWorkflowIcon: { WFWorkflowIconStartColor: 2071128575, WFWorkflowIconGlyphNumber: 59726 },
  WFWorkflowImportQuestions: questions,
  WFWorkflowActions: actions,
}
const output = fileURLToPath(new URL('./Kai.unsigned.shortcut', import.meta.url))
execFileSync('/usr/bin/plutil', ['-convert', 'binary1', '-o', output, '-'], {
  input: JSON.stringify(shortcut),
})
console.log('已生成未签名模板。签名和安装步骤见 docs/iphone.md。')
