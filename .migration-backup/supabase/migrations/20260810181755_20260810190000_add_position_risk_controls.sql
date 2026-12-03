ALTER TABLE public.positions
  ADD COLUMN IF NOT EXISTS stop_loss numeric,
  ADD COLUMN IF NOT EXISTS take_profit numeric;

ALTER TABLE public.positions
  ADD CONSTRAINT positions_stop_loss_positive CHECK (stop_loss IS NULL OR stop_loss > 0),
  ADD CONSTRAINT positions_take_profit_positive CHECK (take_profit IS NULL OR take_profit > 0);