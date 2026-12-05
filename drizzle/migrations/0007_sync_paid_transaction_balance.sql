CREATE OR REPLACE FUNCTION public.sync_transaction_balance()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.valor_original IS NULL THEN
    NEW.valor_original := NEW.amount;
  END IF;
  IF NEW.status = 'paid' THEN
    NEW.valor_recebido := NEW.amount;
    NEW.saldo_aberto := 0;
  ELSIF NEW.saldo_aberto IS NULL THEN
    NEW.saldo_aberto := GREATEST(0, COALESCE(NEW.valor_original, NEW.amount) - COALESCE(NEW.valor_recebido, 0));
  END IF;
  RETURN NEW;
END;
$function$;