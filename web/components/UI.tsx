import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
  type ButtonHTMLAttributes,
} from 'react'
import { AlertCircle, Check, ChevronDown, Clipboard, Inbox, LoaderCircle, X } from 'lucide-react'
import { errorText } from '../api'
export function Brand() {
  return (
    <div className="brand">
      <img src="/logo.svg" alt="" width="36" height="36" />
      <span>
        基连互动 <b>GEO</b>
      </span>
    </div>
  )
}
export function Button({ className = '', children, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={`btn ${className}`} {...props}>
      {children}
    </button>
  )
}
export function Alert({ children, kind = 'warn' }: { children: ReactNode; kind?: string }) {
  return (
    <div role="alert" className={'alert ' + kind}>
      <AlertCircle size={16} />
      <div>{children}</div>
    </div>
  )
}
export function Tag({ children, tone = '' }: { children: ReactNode; tone?: string }) {
  return <span className={'tag ' + tone}>{children}</span>
}
export function Empty({
  title,
  info,
  children,
}: {
  title: string
  info?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="empty">
      <Inbox size={34} />
      <h3>{title}</h3>
      {info && <p>{info}</p>}
      {children}
    </div>
  )
}
export function Title({
  title,
  sub,
  children,
}: {
  title: ReactNode
  sub?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="page-title">
      <div>
        <h1>{title}</h1>
        {sub && <div className="muted">{sub}</div>}
      </div>
      <div className="actions">{children}</div>
    </div>
  )
}
export function Card({
  title,
  extra,
  children,
  className = '',
}: {
  title?: ReactNode
  extra?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={'card ' + className}>
      {(title || extra) && (
        <div className="card-title">
          <h2>{title}</h2>
          <div className="actions">{extra}</div>
        </div>
      )}
      {children}
    </section>
  )
}
export function Modal({
  title,
  close,
  children,
  drawer = false,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  drawer?: boolean
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={drawer ? 'drawer' : wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          const rect = ref.current.getBoundingClientRect()
          if (
            e.clientX < rect.left ||
            e.clientX > rect.right ||
            e.clientY < rect.top ||
            e.clientY > rect.bottom
          )
            close()
        }
      }}
    >
      <header>
        <h2>{title}</h2>
        <Button aria-label="关闭" className="icon" onClick={close}>
          <X />
        </Button>
      </header>
      <div className="modal-content stack">{children}</div>
    </dialog>
  )
}
export type Values = Record<string, string>
export function Form({
  children,
  submit,
  label = '保存',
  cancel,
  disabled,
  footer,
}: {
  children: ReactNode
  submit: (data: Values, form: HTMLFormElement) => Promise<unknown>
  label?: string
  cancel?: () => void
  disabled?: boolean
  footer?: ReactNode
}) {
  const [busy, set] = useState(false),
    [error, fail] = useState('')
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    e.stopPropagation()
    if (busy) return
    const el = e.currentTarget
    set(true)
    fail('')
    try {
      await submit(Object.fromEntries(new FormData(el)) as Values, el)
    } catch (err) {
      fail(errorText(err))
    } finally {
      set(false)
    }
  }
  return (
    <form onSubmit={send} className="stack">
      {children}
      {error && <Alert kind="bad">{error}</Alert>}
      <div className="form-actions">
        {footer}
        {cancel && <Button onClick={cancel}>取消</Button>}
        <Button className="primary" disabled={busy || disabled} type="submit">
          {busy && <LoaderCircle className="spin" />}
          {label}
        </Button>
      </div>
    </form>
  )
}
export type FieldProps = {
  label: string
  name: string
  defaultValue?: string | number | null
  required?: boolean
  placeholder?: string
  type?: string
  hint?: ReactNode
  rows?: number
  min?: number | string
  max?: number | string
  options?: Record<string, string> | string[]
  onChange?: (s: string) => void
  disabled?: boolean
  autoComplete?: string
  maxLength?: number
}
export function Field({
  label,
  name,
  defaultValue,
  required,
  placeholder,
  type = 'text',
  hint,
  rows,
  min,
  max,
  options,
  onChange,
  disabled,
  autoComplete,
  maxLength,
}: FieldProps) {
  const props = {
    name,
    defaultValue: defaultValue ?? undefined,
    required,
    placeholder,
    disabled,
    onChange: onChange
      ? (e: { currentTarget: { value: string } }) => onChange(e.currentTarget.value)
      : undefined,
  }
  return (
    <label className="field">
      <span>
        {label}
        {type === 'datetime-local' && <small>（北京时间）</small>}
        {required && <i aria-hidden="true"> *</i>}
      </span>
      {options ? (
        <select {...props}>
          {Array.isArray(options)
            ? options.map((option) => <option key={option}>{option}</option>)
            : Object.entries(options).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
        </select>
      ) : rows ? (
        <textarea {...props} rows={rows} maxLength={maxLength} />
      ) : (
        <input
          {...props}
          type={type}
          min={min}
          max={max}
          autoComplete={autoComplete}
          maxLength={maxLength}
        />
      )}
      {hint && <small>{hint}</small>}
    </label>
  )
}
export function CheckBox({
  label,
  name,
  checked,
  required,
  onChange,
}: {
  label: ReactNode
  name: string
  checked?: boolean
  required?: boolean
  onChange?: (v: boolean) => void
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        name={name}
        defaultChecked={checked}
        required={required}
        onChange={(e) => onChange?.(e.target.checked)}
      />
      {label}
    </label>
  )
}
export function Choice({
  label,
  value,
  options,
  change,
  icon,
}: {
  label: string
  value: string
  options: Record<string, string>
  change: (s: string) => void
  icon?: ReactNode
}) {
  return (
    <div className="choice">
      {icon}
      <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
        {Object.entries(options).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      <ChevronDown size={14} />
    </div>
  )
}
export function KV({ data }: { data: Record<string, ReactNode> }) {
  return (
    <dl className="kv">
      {Object.entries(data).map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v || '—'}</dd>
        </div>
      ))}
    </dl>
  )
}
export function Copy({ value, label = '复制原问' }: { value: string; label?: string }) {
  const [done, set] = useState(false),
    [manual, show] = useState(false)
  return (
    <>
      <Button
        className="small"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value)
            set(true)
            setTimeout(() => set(false), 1600)
          } catch {
            show(true)
          }
        }}
      >
        {done ? <Check /> : <Clipboard />}
        {done ? '已复制' : label}
      </Button>
      {manual && (
        <Modal title="请选中文字复制" close={() => show(false)}>
          <textarea readOnly rows={8} defaultValue={value} onFocus={(e) => e.currentTarget.select()} />
        </Modal>
      )}
    </>
  )
}
export function Action({
  run,
  children,
  className = '',
  disabled = false,
}: {
  run: () => Promise<unknown>
  children: ReactNode
  className?: string
  disabled?: boolean
}) {
  const [busy, set] = useState(false),
    [error, fail] = useState('')
  return (
    <>
      <Button
        className={className}
        disabled={disabled || busy}
        onClick={async () => {
          if (busy) return
          set(true)
          try {
            fail('')
            await run()
          } catch (e) {
            fail(errorText(e))
          } finally {
            set(false)
          }
        }}
      >
        {busy && <LoaderCircle className="spin" />}
        {children}
      </Button>
      {error && (
        <Modal title="暂时无法继续" close={() => fail('')}>
          <Alert kind="bad">{error}</Alert>
        </Modal>
      )}
    </>
  )
}
